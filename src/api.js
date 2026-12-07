const { InstanceStatus } = require('@companion-module/base')

const Client = require('node-rest-client').Client

const baseAPIUrl = 'https://api.planningcenteronline.com/services/v2'

const { Jimp } = require('jimp')

const { buildCandidates, selectPlan } = require('./nextplan')
const { resolveFilter, filterResponses, describeFilter, planPasses } = require('./planfilter')
const { MINUTE, liveTimes } = require('./planstore')
const {
	parsePlans,
	namedTimeChoices,
	buildSessions,
	preServiceFireTime,
	postServiceFireTime,
	activeSession,
	currentOrNextSession,
	wantFrequentRefresh,
	shouldStopPolling,
	timeSelector,
} = require('./sessions')

const SERVICE_TIMES = { kind: 'service', names: [] }

module.exports = {
	initPCOLive: function () {
		let self = this

		try {
			if (
				self.config.applicationid !== '' &&
				self.config.applicationid !== undefined &&
				self.config.secretkey !== '' &&
				self.config.secretkey !== undefined
			) {
				//get Organization info
				let organization_url = `${baseAPIUrl}`
				self.updateStatus(InstanceStatus.Ok, 'Getting Organization data...')
				self
					.doRest('GET', organization_url, {})
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok, 'Processing Oranization data...')
						if (result.data && result.data.attributes && result.data.attributes.name) {
							self.currentState.dynamicVariables.organization_name = result.data.attributes.name
						} else {
							self.currentState.dynamicVariables.organization_name = 'All'
						}

						self.checkVariables()
					})
					.catch(function (message) {
						self.log('error', 'Error getting Services data: ' + message)
						self.updateStatus(InstanceStatus.ConnectionFailure, message)
					})

				//get Service Types
				let services_url = `${baseAPIUrl}/service_types`

				if (self.config.servicetypeid !== '') {
					let serviceTypeId = self.config.servicetypeid
					services_url += `/${serviceTypeId}`
					self.lastServiceTypeId = serviceTypeId
				} else if (self.config.parentfolder !== '') {
					services_url += `?where[parent_id]=${self.config.parentfolder}`
				}

				let defaultPlanListObj = {}
				defaultPlanListObj.id = '0'
				defaultPlanListObj.label = `(select a plan)`

				self.updateStatus(InstanceStatus.Ok, 'Getting Services data...')
				self.log('info', 'Getting Services data...')
				self
					.doRest('GET', services_url, {})
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok, 'Processing Services data...')
						self.log('info', 'Processing Services data...')
						if (result.data.length > 0) {
							self.currentState.internal.plans_list = []
							self.currentState.internal.plans_list.push(defaultPlanListObj)
							self.processServicesData(result.data)
						} else if (result.data.id) {
							//just one service type returned
							self.currentState.internal.plans_list = []
							self.currentState.internal.plans_list.push(defaultPlanListObj)
							let serviceArray = []
							serviceArray.push(result.data)
							self.processServicesData(serviceArray)
						}

						if (self.config.polling && self.config.servicetypeid_polling && self.config.servicetypeid_polling !== '') {
							self.log('debug', 'Getting Plan Id from Service Type for Polling...')
							self
								.getPlanIdOfServiceType(self.config.servicetypeid_polling)
								.then(function (planId) {
									self.lastServiceTypeId = self.config.servicetypeid_polling
									self.lastPlanId = planId
									self.startInterval()
								})
								.catch(function (message) {
									self.log('error', 'Error getting Plan Id from Service Type for Polling: ' + message)
									self.updateStatus(InstanceStatus.UnknownError, message)
								})
						}
					})
					.catch(function (message) {
						self.log('error', 'Error getting Services data: ' + message)
						self.updateStatus(InstanceStatus.ConnectionFailure, message)
					})
			} else {
				self.log('error', 'Error Initializing: Application ID and Secret Key are required.')
				self.updateStatus(InstanceStatus.BadConfig, 'Application ID and Secret Key are required.')
			}
		} catch (error) {
			self.log('error', 'Error initializing: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error initializing: ' + error)
		}
	},

	processServicesData: function (result) {
		let self = this

		try {
			self.currentState.internal.services = result

			let perpage = self.config.perpage

			if (result.length > 0) {
				self.currentState.internal.services_list = []

				self.currentState.internal.services_withorg_list = []
				let orgListObj = {
					id: '0',
					label: self.currentState.dynamicVariables.organization_name,
				}
				self.currentState.internal.services_withorg_list.push(orgListObj)
			}

			for (let i = 0; i < result.length; i++) {
				let serviceTypeId = result[i].id
				let plans_url = `${baseAPIUrl}/service_types/${serviceTypeId}/plans?include=plan_times&filter=future&per_page=${perpage}&order=sort_date`

				let serviceListObj = {}
				serviceListObj.id = result[i].id
				serviceListObj.label = result[i].attributes.name
				self.currentState.internal.services_list.push(serviceListObj)
				self.currentState.internal.services_withorg_list.push(serviceListObj)

				self.initActions() //update the actions because the dropdown values have changed

				self
					.doRest('GET', plans_url, {})
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok, 'Processing Plans data...')
						if (result.data) {
							self.processPlansData(result.data)
						}

						if (result.included) {
							self.processPlanIncludedData(result.included)
						}
					})
					.catch(function (message) {
						self.log('error', 'Error processing Services data: ' + message)
						self.updateStatus(InstanceStatus.ConnectionFailure, message)
					})
			}

			// Service types are known now: update the filter dropdowns and build the schedule right away
			self.initFeedbacks()
			self.loadPlanNoteCategories()
			self.refreshSchedule(true)

			self.updateStatus(InstanceStatus.Ok)
		} catch (error) {
			self.log('error', 'Error processing Services data: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error processing Services data: ' + error)
		}
	},

	processPlansData: function (result) {
		let self = this

		try {
			let services = self.currentState.internal.services

			for (let j = 0; j < result.length; j++) {
				self.currentState.internal.plans.push(result[j])

				let planListObj = {}
				planListObj.id = result[j].id
				planListObj.serviceTypeId = result[j].relationships.service_type.data.id
				let serviceObj = services.find((s) => s.id === planListObj.serviceTypeId)
				planListObj.label = `${serviceObj.attributes.name} - ${result[j].attributes.dates} (${result[j].id})`
				self.currentState.internal.plans_list.push(planListObj)
			}

			self.initActions() //update the actions because the dropdown values have changed

			self.updateStatus(InstanceStatus.Ok)
		} catch (error) {
			self.log('error', 'Error processing Plans data: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error processing Plans data: ' + error)
		}
	},

	processPlanIncludedData: function (result) {
		let self = this

		try {
			//just push the plan times into an array for now, we will process them later
			for (let j = 0; j < result.length; j++) {
				if (result[j].type == 'PlanTime') {
					self.currentState.internal.plan_times.push(result[j])
				}
				//could maybe do something with another included type here
			}
		} catch (error) {
			self.log('error', 'Error processing Plan Included data: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error processing Plan Included data: ' + error)
		}
	},

	/* Sends a request. Waits out a 429 (Retry-After up to 30 seconds) and tries once more. */
	doRest: function (method, url, body) {
		let self = this

		const attempt = async (retry) => {
			const wait = self.rateGuard ? self.rateGuard.waitMs(Date.now()) : 0
			if (wait > 30 * 1000) {
				throw `429: Planning Center rate limit reached; retry in ${Math.ceil(wait / 1000)}s`
			}
			if (wait > 0) {
				await new Promise((r) => setTimeout(r, wait))
			}
			try {
				return await self.doRestOnce(method, url, body)
			} catch (err) {
				if (err && err.rateLimited) {
					self.log('warn', `Planning Center rate limit reached${retry ? '; waiting to retry' : ''}: ${method} ${url}`)
					if (retry) return attempt(false)
					throw err.message
				}
				throw err
			}
		}

		return attempt(true)
	},

	doRestOnce: function (method, url, body) {
		let self = this

		return new Promise(function (resolve, reject) {
			// Runs inside network callbacks: anything thrown here would crash the connection's process,
			// so every error becomes a rejected request instead.
			function handleResponse(err, result) {
				try {
					handleResponseUnsafe(err, result)
				} catch (error) {
					reject('Bad response from Planning Center: ' + (error && error.message ? error.message : error))
				}
			}

			function handleResponseUnsafe(err, result) {
				if (self.rateGuard && result && result.response && result.response.headers) {
					self.rateGuard.update(result.response.headers, result.response.statusCode, Date.now())
				}
				if (result && result.response && result.response.statusCode === 429) {
					reject({ rateLimited: true, message: '429: ' + result.response.statusMessage })
					return
				}
				if (
					err === null &&
					typeof result === 'object' &&
					(result.response.statusCode === 200 || result.response.statusCode === 201)
				) {
					// A successful response

					let objJson = {}

					// node-rest-client passes undefined data when a compressed response is corrupted
					// (e.g. cut off by a network hiccup)
					if (result.data === undefined || result.data === null) {
						reject('Empty or corrupted response from Planning Center.')
						return
					}

					if (result.data.length > 0) {
						try {
							objJson = JSON.parse(result.data.toString())
						} catch (error) {
							reject('Unable to parse JSON.')
						}
					}

					resolve(objJson)
				} else {
					// Failure. Reject the promise.
					let message = 'Unknown error'

					if (result !== undefined) {
						if (result.response !== undefined) {
							message = result.response.statusCode + ': ' + result.response.statusMessage
						} else if (result.error !== undefined) {
							// Get the error message from the object if present.
							message = result.error.code + ': ' + result.error.message
						}
					}

					reject(message)
				}
			}

			if (self.config.applicationid === '' || self.config.secretkey === '') {
				reject('Invalid Application ID/Secret Key.')
			} else {
				let options_auth = {
					user: self.config.applicationid,
					password: self.config.secretkey,
				}

				let args = {}

				if (body) {
					args = {
						data: body,
					}
				}

				let client = new Client(options_auth)
				// node-rest-client re-emits parser errors on the client; without a listener they crash the process
				client.on('error', function (error) {
					handleResponse(true, { error: error && error.code ? error : { code: 'ERROR', message: String(error) } })
				})

				switch (method) {
					case 'POST':
						client
							.post(url, function (data, response) {
								handleResponse(null, { data: data, response: response })
							})
							.on('error', function (error) {
								handleResponse(true, { error: error })
							})
						break
					case 'GET':
						client
							.get(url, function (data, response) {
								handleResponse(null, { data: data, response: response })
							})
							.on('error', function (error) {
								handleResponse(true, { error: error })
							})
						break
					default:
						throw new Error('Invalid method')
						break
				}
			}
		})
	},

	/* Takes control of the PCO plan which is needed before the plan can be changed. */
	takeControl: function (serviceTypeId, planId) {
		let self = this

		try {
			let live_url = `${baseAPIUrl}/service_types/${serviceTypeId}/plans/${planId}/live`

			let toggle_url = live_url + '/toggle_control'

			return new Promise(function (resolve, reject) {
				self
					.doRest('GET', live_url, {})
					.then(function (result) {
						if (result.data.links.controller === null) {
							//no one is controlling this plan, so let's take control
							self
								.doRest('POST', toggle_url, {})
								.then(function (result) {
									if (result && result.data && result.data.links) {
										self.currentState.internal.currentController = result.data.links.controller
									}
									resolve(result)
								})
								.catch(function (message) {
									self.log('error', 'Error togggling control: ' + message)
									self.updateStatus(InstanceStatus.ConnectionFailure, 'Error toggling control: ' + message)
								})
						} else {
							//someone is in control, so let's check to see who it is
							if (result.data.links.controller === self.currentState.internal.currentController) {
								//no need to do anything, we are currently in control
								resolve(result)
							} else {
								//we aren't in control, so we need to take control by first toggling the controller to null
								self
									.doRest('POST', toggle_url, {})
									.then(function (result) {
										//now toggle it back to us
										self
											.doRest('POST', toggle_url, {})
											.then(function (result) {
												//we should be in control now, let's save the controller to an internal variable so we know who "we" are next time
												self.currentState.internal.currentController = result.data.links.controller
												resolve(result)
											})
											.catch(function (message) {
												self.log('error', 'Error togggling control: ' + message)
												self.updateStatus(InstanceStatus.ConnectionFailure, 'Error toggling control: ' + message)
											})
									})
									.catch(function (message) {
										self.log('error', 'Error togggling control: ' + message)
										self.updateStatus(InstanceStatus.ConnectionFailure, 'Error toggling control: ' + message)
									})
							}
						}
					})
					.catch(function (message) {
						self.log('error', 'Error Taking Control of Plan: ' + message)
						self.updateStatus(InstanceStatus.ConnectionFailure, message)
					})
			})
		} catch (error) {
			self.log('error', 'Error controlling plan: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error controlling plan: ' + error)
		}
	},

	/* Releases control of the PCO plan */
	releaseControl: function (serviceTypeId, planId) {
		let self = this

		try {
			let live_url = `${baseAPIUrl}/service_types/${serviceTypeId}/plans/${planId}/live`
			let toggle_url = live_url + '/toggle_control'

			return new Promise(function (resolve, reject) {
				self
					.doRest('GET', live_url, {})
					.then(function (result) {
						if (result.data.links.controller !== null) {
							//let's release control
							self
								.doRest('POST', toggle_url, {})
								.then(function (result) {
									resolve(result)
								})
								.catch(function (message) {
									self.log('error', message)
									self.updateStatus(InstanceStatus.ConnectionFailure, message)
								})
						}
					})
					.catch(function (message) {
						self.log('error', 'Error Releasing Control of Plan: ' + message)
						self.updateStatus(InstanceStatus.ConnectionFailure, message)
					})
			})
		} catch (error) {
			self.log('error', 'Error controlling plan: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error controlling plan: ' + error)
		}
	},

	controlLive: function (serviceTypeId, planId, direction) {
		let self = this

		try {
			self.controlLiveAsync(serviceTypeId, planId, direction).catch(function (message) {
				self.log('error', 'Error Controlling LIVE: ' + message)
				self.updateStatus(InstanceStatus.ConnectionFailure, message)
			})
		} catch (error) {
			self.log('error', 'Error controlling plan: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error controlling plan: ' + error)
		}
	},

	/* Same as controlLive, but returns a promise that rejects on error. */
	controlLiveAsync: function (serviceTypeId, planId, direction) {
		let self = this

		{
			let baseUrl = `${baseAPIUrl}/service_types/${serviceTypeId}/plans/${planId}/live`

			let url

			switch (direction) {
				case 'next':
					url = baseUrl + '/go_to_next_item?include=items,current_item_time'
					break
				case 'previous':
					url = baseUrl + '/go_to_previous_item?include=items,current_item_time'
					break
				case 'reset':
					baseUrl = `${baseAPIUrl}/service_types/${serviceTypeId}/plans/${planId}`
					url = baseUrl + '/reset_live_times'
					break
			}

			return self.doRest('POST', url, {}).then(function (result) {
				//plan was moved, let's process the results
				self.lastServiceTypeId = serviceTypeId
				self.lastPlanId = planId
				self.processLiveData(result)
				self.startInterval()
			})
		}
	},

	getCurrentLive: function () {
		let self = this

		try {
			let serviceTypeId = self.lastServiceTypeId
			let planId = self.lastPlanId

			if (serviceTypeId && planId) {
				let url = `${baseAPIUrl}/service_types/${serviceTypeId}/plans/${planId}/live?include=items,current_item_time`

				self
					.doRest('GET', url, {})
					.then(function (result) {
						self.processLiveData(result)
					})
					.catch(function (message) {
						self.log('error', 'Error Getting LIVE data: ' + message)
						self.updateStatus(InstanceStatus.ConnectionFailure, 'Error Getting LIVE data: ' + message)
						if (self.config.verbose) {
							self.log('debug', 'Stopping Update Interval.')
						}
						self.stopInterval()
						self.restartModule()
					})
			} else {
				//we can't get the current live data because we don't know what plan they are controlling
			}
		} catch (error) {
			self.log('error', 'Error getting current live data: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error getting current live data: ' + error)
		}
	},

	restartModule: function () {
		let self = this

		if (self.config.verbose) {
			self.log('debug', 'Restarting Connection Logic in 15 seconds...')
		}
		setTimeout(function () {
			self.initPCOLive()
		}, 15000)
	},

	processLiveData: function (result) {
		let self = this

		try {
			if (result.errors) {
				self.log('error', result.errors)
				self.updateStatus(InstanceStatus.ConnectionFailure, result.errors)
			} else {
				if (result.data && result.data.attributes) {
					self.currentState.dynamicVariables['plan_title'] = result.data.attributes.title
					self.currentState.dynamicVariables['plan_series'] = result.data.attributes.series_title
				}

				let items = result.included

				let currentItemTimeId =
					result.data.relationships.current_item_time.data && result.data.relationships.current_item_time.data.id
				let currentItemTime = result.included.find((res) => res.type === 'ItemTime' && res.id === currentItemTimeId)
				let currentItemId =
					currentItemTime &&
					currentItemTime.relationships &&
					currentItemTime.relationships.item.data &&
					currentItemTime.relationships.item.data.id

				if (currentItemId) {
					let index = items.findIndex((i) => i.id === currentItemId)
					let item = items.find((i) => i.id === currentItemId)

					//if the item type is ItemTime, then this is "END OF SERVICE"
					if (item.type === 'ItemTime') {
						self.lastPlanItemId = item.id
					} else {
						//current plan time id
						let planTimeId = item.relationships.plan_time
						//with a servicetype id and a plan time id, we can find the current plan name

						let dtTimeStarted = new Date(currentItemTime.attributes.live_start_at)
						let timeStarted_formatted = dtTimeStarted.toLocaleTimeString()
						let dtTimeShouldFinish = new Date(dtTimeStarted.getTime() + item.attributes.length * 1000)

						if (item.id !== self.lastPlanItemId) {
							//start the interval to calculate time remaining
							//this will make it look nicer displaying the time rather than only updating whenever the polling updates
							self.lastPlanItemId = item.id
							self.startPlanItemTimeRemainingInterval(dtTimeStarted, dtTimeShouldFinish)
						}

						let timeLength = item.attributes.length
						let timeLength_formatted = Math.floor(timeLength / 60) + ':' + ('0' + Math.floor(timeLength % 60)).slice(-2)

						//get the length of only the ones without type of header
						let itemsWithoutHeader = items.filter(
							(item) => item.attributes.item_type !== 'header' && item.type === 'Item'
						)

						if (itemsWithoutHeader) {
							let indexWithoutHeader = itemsWithoutHeader.findIndex((i) => i.id === currentItemId)
							self.currentState.dynamicVariables['plan_index'] = indexWithoutHeader + 1
							self.currentState.dynamicVariables['plan_length'] = itemsWithoutHeader.length
						} else {
							self.currentState.dynamicVariables['plan_index'] = index + 1
							self.currentState.dynamicVariables['plan_length'] = items.length
						}

						self.currentState.dynamicVariables['plan_currentitem'] = item.attributes.title
						self.currentState.dynamicVariables['plan_currentitem_time_length'] = timeLength_formatted
						self.currentState.dynamicVariables['plan_currentitem_time_started'] = timeStarted_formatted
						self.currentState.dynamicVariables['plan_currentitem_time_shouldfinish'] =
							dtTimeShouldFinish.toLocaleTimeString()

						//if the item type is a song, grab the key name and other stuff
						if (item.attributes.item_type == 'song') {
							self.currentState.dynamicVariables['plan_currentitem_key'] = item.attributes.key_name
						} else {
							self.currentState.dynamicVariables['plan_currentitem_key'] = ''
						}

						//description
						if (item.attributes.description) {
							self.currentState.dynamicVariables['plan_currentitem_description'] = item.attributes.description
						} else {
							self.currentState.dynamicVariables['plan_currentitem_description'] = ''
						}

						self.getItemNotes(item.id).then((notes) => {
							let variableObj = {}

							//loop through every item category and clear the variable for that category
							// this will ensure that if there are no notes for a category, the variable will be empty
							self.planItemNoteCategories.forEach((category) => {
								let variableId = 'plan_currentitem_notes_' + self.sanitize(category.name)
								if (!variableObj[variableId]) {
									variableObj[variableId] = ''
								}
							})

							//now loop through the notes and assign them to the variable
							notes.forEach((note) => {
								let categoryName = note.attributes.category_name
								let variableId = 'plan_currentitem_notes_' + self.sanitize(categoryName)
								let variableName = 'Plan Current Item Notes - ' + categoryName

								variableObj[variableId] = note.attributes.content
							})

							self.setVariableValues(variableObj)
						})

						self.currentState.dynamicVariables['plan_nextitem'] = ''
						self.currentState.dynamicVariables['plan_nextitem_time_length'] = ''
						self.currentState.dynamicVariables['plan_nextitem_key'] = ''

						if (index < items.length) {
							for (let i = index + 1; i < items.length; i++) {
								//if next thing is an item, not a header, grab the title
								//if the next thing is an ItemTime, not an Item, it's likely the "END OF SERVICE"

								if (items[i].attributes.item_type == 'item' || items[i].attributes.item_type == 'song') {
									//if the item type is a song, grab the key name and other stuff
									if (item.attributes.item_type == 'song') {
										self.currentState.dynamicVariables['plan_nextitem_key'] = item.attributes.key_name
									}

									self.currentState.dynamicVariables['plan_nextitem'] = items[i].attributes.title
									let timeLength = items[i].attributes.length
									let timeLength_formatted =
										Math.floor(timeLength / 60) + ':' + ('0' + Math.floor(timeLength % 60)).slice(-2)
									self.currentState.dynamicVariables['plan_nextitem_time_length'] = timeLength_formatted

									if (items[i].attributes.description) {
										self.currentState.dynamicVariables['plan_nextitem_description'] = items[i].attributes.description
									} else {
										self.currentState.dynamicVariables['plan_nextitem_description'] = ''
									}

									self.getItemNotes(items[i].id).then((notes) => {
										let variableObj = {}

										//loop through every item category and clear the variable for that category
										// this will ensure that if there are no notes for a category, the variable will be empty
										self.planItemNoteCategories.forEach((category) => {
											let variableId = 'plan_nextitem_notes_' + self.sanitize(category.name)
											if (!variableObj[variableId]) {
												variableObj[variableId] = ''
											}
										})

										//now loop through the notes and assign them to the variable
										notes.forEach((note) => {
											let categoryName = note.attributes.category_name
											let variableId = 'plan_nextitem_notes_' + self.sanitize(categoryName)
											let variableName = 'Plan Next Item Notes - ' + categoryName

											variableObj[variableId] = note.attributes.content
										})

										self.setVariableValues(variableObj)
									})
									break
								}

								if (items[i].type == 'ItemTime') {
									self.currentState.dynamicVariables['plan_nextitem'] = 'END OF SERVICE'
									self.currentState.dynamicVariables['plan_nextitem_time_length'] = ''
									break
								}
							}
						}
					}
				} else {
					//no current item, so we must be at the beginning of the plan
					clearInterval(self.ITEM_TIME_REMAINING_INTERVAL) //stop the interval that shows the time remaining
					self.ITEM_TIME_REMAINING_INTERVAL = null

					//get the service start time
					let dtTimeStarted = new Date(result.data.attributes.live_start_at)

					//get the length of all the pre-service items
					let preServiceItems = items.filter(
						(item) =>
							item.attributes.item_type !== 'header' &&
							item.type === 'Item' &&
							item.attributes.service_position == 'pre'
					)
					let preServiceItemsLength = 0
					if (preServiceItems) {
						preServiceItemsLength = preServiceItems.reduce((a, b) => a + b.attributes.length, 0)
					}

					self.currentState.dynamicVariables['plan_index'] = ''
					self.currentState.dynamicVariables['plan_currentitem_time_length'] = '' //show the service time start here
					self.currentState.dynamicVariables['plan_currentitem_time_started'] = ''
					self.currentState.dynamicVariables['plan_currentitem_time_shouldfinish'] = ''
					self.currentState.dynamicVariables['plan_currentitem_time_remaining_seconds'] = ''
					self.currentState.dynamicVariables['plan_currentitem_time_remaining'] = '' //show the countdown to service start here (it's not a countdown to the service start time but a countdown to the service start time minus whatever pre service item lengths exist)
					self.currentState.dynamicVariables['plan_currentitem'] = 'START OF SERVICE'

					self.currentState.dynamicVariables['plan_nextitem'] = ''
					self.currentState.dynamicVariables['plan_nextitem_time_length'] = ''
					self.currentState.dynamicVariables['plan_nextitem_key'] = ''

					self.lastPlanItemId = null
				}

				self.updateStatus(InstanceStatus.Ok)
				self.checkVariables()
				self.checkFeedbacks()
			}
		} catch (error) {
			self.log('error', 'Error processing LIVE data: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error processing LIVE data: ' + error)
		}
	},

	getItemNoteCategories: function () {
		//https://api.planningcenteronline.com/services/v2/service_types/{service_type_id}/item_note_categories
		let self = this

		//get the categories and then assign them to self.planItemNoteCategories with id, categoryName, variableId (santized), and variableName
		if (!self.lastServiceTypeId) {
			return Promise.reject('No Service Type Id set. Please select a service type first.')
		}

		self.slowData.categoriesServiceTypeId = self.lastServiceTypeId
		self.slowData.categoriesAt = Date.now()

		return new Promise(function (resolve, reject) {
			self
				.doRest(
					'GET',
					`https://api.planningcenteronline.com/services/v2/service_types/${self.lastServiceTypeId}/item_note_categories`,
					{}
				)
				.then(function (result) {
					// Process the result and assign to self.planItemNoteCategories for both currentitem and nextitem
					self.planItemNoteCategories = result.data.map((category) => {
						return {
							id: category.id,
							name: category.attributes.name,
						}
					})
					self.initVariables() //initialize the variables for the item note categories
					self.checkVariables() //check the variables to update the UI
					self.checkFeedbacks() //check the feedbacks to update the UI
					// Resolve the promise with the categories
					resolve(result.data)
				})
				.catch(function (error) {
					reject(error)
				})
		})
	},

	sanitize: function (str) {
		if (typeof str !== 'string') {
			return ''
		}

		// Remove any characters that are not alphanumeric, underscore, or hyphen
		return str.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase()
	},

	//Get the notes for the current item
	getItemNotes: function (itemId) {
		//GET https://api.planningcenteronline.com/services/v2/service_types/{service_type_id}/plans/{plan_id}/items/{item_id}/item_notes
		let self = this

		return new Promise(function (resolve, reject) {
			self
				.doRest(
					'GET',
					`https://api.planningcenteronline.com/services/v2/service_types/${self.lastServiceTypeId}/plans/${self.lastPlanId}/items/${itemId}/item_notes`,
					{}
				)
				.then(function (result) {
					resolve(result.data)
				})
				.catch(function (error) {
					reject(error)
				})
		})
	},

	startPlanItemTimeRemainingInterval: function (dtTimeStarted, dtTimeShouldFinish) {
		let self = this

		clearInterval(self.ITEM_TIME_REMAINING_INTERVAL)

		self.ITEM_TIME_REMAINING_INTERVAL = setInterval(function () {
			try {
				let dtNow = new Date()
				let timeRemaining = Math.floor((dtTimeShouldFinish.getTime() - dtNow.getTime()) / 1000)
				let timeRemaining_formatted =
					Math.floor(Math.abs(timeRemaining) / 60) + ':' + ('0' + Math.floor(Math.abs(timeRemaining) % 60)).slice(-2)
				if (timeRemaining < 0) {
					timeRemaining_formatted = '-' + timeRemaining_formatted
				}
				self.currentState.dynamicVariables['plan_currentitem_time_remaining_seconds'] = timeRemaining
				self.currentState.dynamicVariables['plan_currentitem_time_remaining'] = timeRemaining_formatted
				self.checkVariables()
				self.checkFeedbacks()
			} catch (error) {
				//just silently fail to the terminal because it's just a variable update
				console.log('Error updating plan item time remaining: ')
				console.log(error)
			}
		}, 1000)
	},

	getPlanIdOfServiceType: function (serviceTypeId) {
		let self = this

		try {
			let plans_url = `${baseAPIUrl}/service_types/${serviceTypeId}/plans?filter=future&per_page=1&order=sort_date`

			return new Promise(function (resolve, reject) {
				self
					.doRest('GET', plans_url, {})
					.then(function (result) {
						resolve(result.data[0].id)
					})
					.catch(function (message) {
						self.log('error', 'Error getting Plan Id from Service Type: ' + message)
						self.updateStatus(InstanceStatus.ConnectionFailure, message)
					})
			})
		} catch (error) {
			self.log('error', 'Error getting Plan Id of service type: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error getting next Plan Id by Service Type Id: ' + error)
		}
	},

	/* ---- Plan cache shared by the "Any Service Type" actions and the Pre/Post-Service conditions ---- */

	/* Finds the plan to control across the filtered service types (see src/nextplan.js for the rules).
	   Uses the cached schedule, and re-reads the times of only the plan(s) it is about to pick.
	   Resolves to { planId, serviceTypeId, label, reason }. */
	getNextPlanAnyServiceType: async function (direction, options = {}) {
		let self = this

		const filter = resolveFilter(self.config, options)
		await self.ensureFreshPlanStore()

		// Keep following the plan this connection last advanced while LIVE is still on one of its items
		const sticky = await self.stickyPlanIfStillRunning(filter, options)
		if (sticky) {
			self.log('info', `Plan for "${direction}": ${sticky.label} [${sticky.reason}]`)
			return sticky
		}

		const freshTimes = new Set()
		const checkedNotes = new Set()
		let choice = null

		for (let i = 0; i < 6; i++) {
			const { responses, unknownPlanIds } = filterResponses(self.planStore.toResponses(), filter, self.noteCache, 'include')
			choice = selectPlan(buildCandidates(responses), direction, Date.now(), options)
			if (!choice) break

			// Notes needed for the filter but not loaded yet: load them and pick again
			if (unknownPlanIds.includes(choice.planId) && !checkedNotes.has(choice.planId)) {
				checkedNotes.add(choice.planId)
				await self.fetchPlanNotes(choice.planId)
				continue
			}

			// Make sure we know whether this plan has started/ended in LIVE right now
			if (!freshTimes.has(choice.planId)) {
				freshTimes.add(choice.planId)
				await self.fetchPlanTimes(choice.planId)
				continue
			}
			break
		}

		if (!choice) {
			throw `No upcoming or in-progress plan found (${describeFilter(filter, self.serviceTypeNames())}).`
		}

		self.log('info', `Plan for "${direction}": ${choice.label} [${choice.reason}]`)
		return choice
	},

	/* The plan this connection last advanced, if LIVE is still on one of its items (1 request).
	   Only within 6 hours of that press, and not once it's past its scheduled end + abandonMinutes. */
	stickyPlanIfStillRunning: async function (filter, options = {}) {
		let self = this
		const last = self.lastAnyTypePlan
		const now = Date.now()
		if (!last || now - last.at > 6 * 60 * MINUTE) return null

		const p = self.planStore.get(last.planId)
		if (!p) return null
		let passes = planPasses(p, filter, self.noteCache)
		if (passes === 'unknown') {
			await self.fetchPlanNotes(p.planId) // notes needed for this filter
			passes = planPasses(p, filter, self.noteCache)
		}
		if (passes !== 'yes') return null

		const serviceEnds = p.times
			.filter((t) => String(t.attributes?.time_type).toLowerCase() === 'service')
			.map((t) => new Date(t.attributes?.ends_at).getTime())
			.filter((x) => !Number.isNaN(x))
		const abandonMs = (options.abandonMinutes ?? 60) * MINUTE
		if (serviceEnds.length > 0 && now > Math.max(...serviceEnds) + abandonMs) return null

		try {
			const live = await self.doRest(
				'GET',
				`${baseAPIUrl}/service_types/${p.serviceTypeId}/plans/${p.planId}/live?include=current_item_time`,
				{}
			)
			if (!live?.data?.relationships?.current_item_time?.data) return null // not started, or finished
		} catch (message) {
			self.log('warn', `Could not check LIVE for plan ${p.planId}: ${message}`)
			return null
		}

		return {
			planId: p.planId,
			serviceTypeId: p.serviceTypeId,
			label: `${p.serviceTypeName} - ${p.plan.attributes?.dates || p.plan.attributes?.title || ''} (${p.planId})`,
			reason: 'still on an item in LIVE',
		}
	},

	/* Live times on a plan's service times that were recorded more than 12 hours before the planned
	   start (leftovers from a test run). Returns the earliest such time (ms) or null. */
	staleTestRunAt: function (planId) {
		let self = this
		const p = self.planStore.get(planId)
		if (!p) return null
		let found = null
		for (const t of p.times) {
			const a = t.attributes || {}
			if (String(a.time_type).toLowerCase() !== 'service' || !a.live_starts_at) continue
			if (liveTimes(a).liveStartsAt === null) {
				const ms = new Date(a.live_starts_at).getTime()
				if (found === null || ms < found) found = ms
			}
		}
		return found
	},

	serviceTypeNames: function () {
		const names = {}
		for (const st of this.currentState.internal.services_list || []) names[st.id] = st.label
		return names
	},

	/* Gets plans (with plan_times) from yesterday onward for every loaded service type. */
	fetchPlansAllServiceTypes: async function (perPage) {
		let self = this

		const serviceTypes = (self.currentState.internal.services_list || []).filter((s) => s.id && s.id !== '')
		if (serviceTypes.length === 0) {
			throw 'No Service Types loaded. Check the instance configuration.'
		}

		// Start from yesterday so a service that has already started (or is running late) is still returned.
		const after = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

		return Promise.all(
			serviceTypes.map(async (st) => {
				const base = `${baseAPIUrl}/service_types/${st.id}/plans?include=plan_times&order=sort_date&per_page=${perPage}`
				let response
				try {
					response = await self.doRest('GET', `${base}&filter=after&after=${after}`, {})
				} catch (message) {
					self.log('warn', `Could not get plans after ${after} for Service Type ${st.label}: ${message}. Trying future plans.`)
					try {
						response = await self.doRest('GET', `${base}&filter=future`, {})
					} catch (message2) {
						self.log('error', `Could not get plans for Service Type ${st.label}: ${message2}`)
						response = null
					}
				}
				return { serviceTypeId: st.id, serviceTypeName: st.label, response }
			})
		)
	},

	/* Full refresh if the cache is missing or more than 16 minutes old. */
	ensureFreshPlanStore: async function () {
		let self = this
		const age = self.planStore.refreshedAt === null ? Infinity : Date.now() - self.planStore.refreshedAt
		if (age > 16 * MINUTE || self.planStore.plans.size === 0) {
			await self.refreshSchedule(true)
		}
		if (self.planStore.refreshedAt === null) {
			throw 'Could not load plans from Planning Center.'
		}
	},

	/* Re-reads one plan's times (1 request). */
	fetchPlanTimes: async function (planId) {
		let self = this
		const p = self.planStore.get(planId)
		if (!p) return
		try {
			const result = await self.doRest(
				'GET',
				`${baseAPIUrl}/service_types/${p.serviceTypeId}/plans/${p.planId}/plan_times?per_page=100`,
				{}
			)
			if (self.planStore.updatePlanTimes(planId, result)) {
				self.rebuildSchedule()
			}
		} catch (message) {
			self.log('warn', `Could not re-read times for plan ${planId}, using cached times: ${message}`)
		}
	},

	/* Reads one plan's notes into the notes cache (1 request). */
	fetchPlanNotes: async function (planId) {
		let self = this
		const p = self.planStore.get(planId)
		if (!p) return
		try {
			const result = await self.doRest(
				'GET',
				`${baseAPIUrl}/service_types/${p.serviceTypeId}/plans/${p.planId}/notes?per_page=100`,
				{}
			)
			const notes = (result.data || []).map((n) => ({
				category: n.attributes?.category_name || '',
				content: n.attributes?.content || '',
			}))
			self.noteCache.set(String(planId), { notes, fetchedAt: Date.now() })
			self.noteCacheVersion++
		} catch (message) {
			self.log('warn', `Could not read notes for plan ${planId}: ${message}`)
		}
	},

	/* Is a plan-note filter in use (connection default, or a condition/action that used one in the last 2 hours)? */
	noteFilterInUse: function () {
		let self = this
		if (resolveFilter(self.config, {}).note) return true
		return self.noteFilterSeenAt !== null && Date.now() - self.noteFilterSeenAt < 2 * 60 * MINUTE
	},

	/* Loads missing or stale notes for plans from 12 hours ago to 2 days ahead, in the service types a note
	   filter applies to. Notes are re-read every 15 minutes around services, every hour otherwise. */
	prefetchNotes: async function () {
		let self = this
		if (self.notesPrefetching || !self.noteFilterInUse()) return
		self.notesPrefetching = true
		try {
			const now = Date.now()
			const maxAge = (self.scheduleBusy ? 15 : 60) * MINUTE
			const noteFilters = [resolveFilter(self.config, {}), ...[...self.seenTriggerFilters.values()].map((x) => x.filter)].filter(
				(f) => f.note
			)
			const typeNeedsNotes = (st) =>
				noteFilters.length === 0 || noteFilters.some((f) => f.serviceTypes === null || f.serviceTypes.includes(st))
			const ids = self.planStore
				.planIdsWithTimesBetween(now - 12 * 60 * MINUTE, now + 48 * 60 * MINUTE)
				.filter((id) => typeNeedsNotes(self.planStore.get(id).serviceTypeId))
			for (const id of ids) {
				const cached = self.noteCache.get(id)
				if (cached && now - cached.fetchedAt < maxAge) continue
				if (self.rateGuard.isBusy(Date.now())) break // try again on the next refresh
				await self.fetchPlanNotes(id)
			}
		} finally {
			self.notesPrefetching = false
		}
		self.updateScheduleState(false)
	},

	/* ---- Pre-Service / Post-Service trigger schedule ---- */

	/* Re-reads every loaded service type's plans from PCO (one request per service type). */
	refreshSchedule: function (force = false) {
		let self = this

		if (self.scheduleRefreshPromise) return self.scheduleRefreshPromise
		if (!force && self.rateGuard.isBusy(Date.now())) {
			if (self.config.verbose) self.log('debug', 'Planning Center is busy; postponing schedule refresh.')
			return Promise.resolve()
		}

		self.lastScheduleAttemptAt = Date.now()
		self.scheduleRefreshPromise = (async () => {
			try {
				// Every service in the next few days (and a running one from earlier today).
				const responses = await self.fetchPlansAllServiceTypes(10)
				if (responses.every((r) => !r.response)) throw 'All plan requests failed.'
				self.planStore.replaceFromResponses(responses, Date.now())

				// Forget notes for plans that are no longer in the cache (nothing reads them)
				for (const planId of self.noteCache.keys()) {
					if (!self.planStore.get(planId)) self.noteCache.delete(planId)
				}
				self.rebuildSchedule()

				// Update the "Named Time" dropdown if the list of rehearsal/other time names changed
				const choices = namedTimeChoices(self.schedule.plans)
				if (JSON.stringify(choices) !== JSON.stringify(self.NAMED_TIME_CHOICES)) {
					self.NAMED_TIME_CHOICES = choices
					self.initFeedbacks()
				}
			} catch (message) {
				// Service types may simply not be loaded yet right after startup
				if (self.config.verbose) {
					self.log('debug', 'Could not refresh service schedule: ' + message)
				}
			} finally {
				self.scheduleRefreshPromise = null
			}
			self.prefetchNotes() // no-op unless a note filter is in use
			self.updateScheduleState(false)
		})()
		return self.scheduleRefreshPromise
	},

	/* Rebuilds the unfiltered blocks from the plan cache (no requests). */
	rebuildSchedule: function () {
		let self = this
		const plans = parsePlans(self.planStore.toResponses())
		self.schedule = { plans, sessions: buildSessions(plans, self.config.sessionGap ?? 120) }
	},

	/* Blocks built from only the plans that pass `filter`. Cached until the plans, notes or filter change. */
	filteredSchedule: function (filter, selector = SERVICE_TIMES, gap = null) {
		let self = this
		gap = gap ?? self.config.sessionGap ?? 120
		const key = `${self.planStore.version}|${self.noteCacheVersion}|${gap}|${JSON.stringify(selector)}|${JSON.stringify(filter)}`
		const cached = self.filteredScheduleCache.get(key)
		if (cached) return cached

		const { responses, unknownPlanIds } = filterResponses(self.planStore.toResponses(), filter, self.noteCache, 'exclude')
		const plans = parsePlans(responses)
		const now = Date.now()
		const near = new Set(self.planStore.planIdsWithTimesBetween(now - 12 * 60 * MINUTE, now + 48 * 60 * MINUTE))
		const result = {
			plans,
			sessions: buildSessions(plans, gap, selector),
			// Notes still loading for a plan that matters soon: don't decide anything yet
			waitingForNotes: unknownPlanIds.some((id) => near.has(id)),
		}

		if (self.filteredScheduleCache.size > 50) self.filteredScheduleCache.clear()
		self.filteredScheduleCache.set(key, result)
		return result
	},

	/* Runs every 10 seconds: refresh the cache when due, stop polling after a block, update variables and conditions. */
	updateScheduleState: function (allowRefresh = true) {
		let self = this
		const now = Date.now()

		if (allowRefresh) self.maybeRefreshSchedule(now)

		if (self.schedule && self.INTERVAL && self.lastPlanId) {
			// Stop polling once the controlled plan's block is over (only if it wasn't already over when polling started).
			// Blocks follow the connection's plan filter; a plan outside the filter uses the unfiltered blocks.
			const stopAfter = self.config.pollingAutoStopMinutes ?? 30
			const filtered = self.filteredSchedule(resolveFilter(self.config, {})).sessions
			const sessions = filtered.some((s) => s.plans.some((p) => p.planId === String(self.lastPlanId)))
				? filtered
				: self.schedule.sessions
			if (
				shouldStopPolling(sessions, self.lastPlanId, now, stopAfter) &&
				!shouldStopPolling(sessions, self.lastPlanId, self.pollingStartedAt || now, stopAfter)
			) {
				self.log('info', `Services are over; stopping polling of plan ${self.lastPlanId} to save API requests.`)
				self.stopInterval()
			}
		}

		const fmt = (ms) => (ms ? new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '')
		const fmtDate = (ms) =>
			ms ? new Date(ms).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : ''

		// The block variables follow the connection's plan filter
		const sessions = self.schedule ? self.filteredSchedule(resolveFilter(self.config, {})).sessions : []
		const session = currentOrNextSession(sessions, now)
		const dv = self.currentState.dynamicVariables
		dv.session_name = session ? session.label : ''
		dv.session_date = session ? fmtDate(session.firstStart) : ''
		dv.session_first_service_start = session ? fmt(session.firstStart) : ''
		dv.session_last_service_end = session ? fmt(session.plannedEnd) : ''
		dv.session_service_count = session ? session.services.length : ''

		self.checkVariables()
		self.checkFeedbacks('preservice_trigger', 'postservice_trigger')
	},

	/* Every minute near a block (from "scheduleBusyMinutesBefore" before it until it's over), every 15 minutes otherwise. */
	maybeRefreshSchedule: function (now) {
		let self = this
		// Busy if a block (of services, or of the rehearsals / other times a condition uses) is near, for the
		// connection's filter or for any filter a Pre/Post condition used recently
		const minutesBefore = self.config.scheduleBusyMinutesBefore ?? 120
		const uses = [{ filter: resolveFilter(self.config, {}), selector: SERVICE_TIMES, gap: null }]
		for (const [key, seen] of self.seenTriggerFilters) {
			if (now - seen.at > 2 * 60 * MINUTE) self.seenTriggerFilters.delete(key)
			else uses.push(seen)
		}
		const busy = self.schedule
			? uses.some((u) => wantFrequentRefresh(self.filteredSchedule(u.filter, u.selector, u.gap).sessions, now, minutesBefore))
			: true
		self.scheduleBusy = busy
		const every = busy ? MINUTE : 15 * MINUTE
		const last = Math.max(self.planStore.refreshedAt || 0, self.lastScheduleAttemptAt || 0)
		// After a failed attempt, retry within a minute
		const due = self.planStore.refreshedAt === null || self.lastScheduleAttemptAt > self.planStore.refreshedAt ? MINUTE : every
		if (now - last >= due) {
			self.refreshSchedule()
		}
	},

	/* Shared by the Pre/Post-Service feedbacks */
	triggerSchedule: function (options) {
		let self = this
		if (!self.schedule) return null
		const filter = resolveFilter(self.config, options)
		// Services, or the rehearsals / other times this condition groups into blocks
		const selector = timeSelector(options)
		const gap = options.customGap ? Number(options.gapMinutes) || 0 : null
		const useKey = JSON.stringify([filter, selector, gap])
		self.seenTriggerFilters.set(useKey, { filter, selector, gap, at: Date.now() })
		if (filter.note) {
			const first = self.noteFilterSeenAt === null
			self.noteFilterSeenAt = Date.now()
			if (first) setTimeout(() => self.prefetchNotes(), 0)
		}
		const fs = self.filteredSchedule(filter, selector, gap)
		if (fs.waitingForNotes) {
			setTimeout(() => self.prefetchNotes(), 0)
			return 'wait'
		}
		return fs
	},

	/* Runs a Pre/Post check. While notes are still loading, keeps the previous answer so the
	   condition can't flip off and on (which would run a trigger twice). */
	triggerResult: function (feedbackId, options, compute) {
		let self = this
		const fs = self.triggerSchedule(options)
		let result
		if (fs === 'wait') {
			result = self.lastTriggerResults.get(feedbackId) ?? false
		} else {
			result = fs ? compute(fs) : false
		}
		if (feedbackId) self.lastTriggerResults.set(feedbackId, result)
		return result
	},

	/* Called by the Pre-Service feedback */
	isPreServiceActive: function (options, feedbackId) {
		let self = this
		return self.triggerResult(feedbackId, options, (fs) => {
			const fireAt = (session) => preServiceFireTime(session, fs.plans, options)
			return (
				activeSession(fs.sessions, Date.now(), fireAt, options.activeMinutes, self.moduleStartedAt, options.catchUp) !==
				null
			)
		})
	},

	/* Called by the Post-Service feedback */
	isPostServiceActive: function (options, feedbackId) {
		let self = this
		return self.triggerResult(feedbackId, options, (fs) => {
			const now = Date.now()
			const fireAt = (session) => postServiceFireTime(session, now, options)
			return activeSession(fs.sessions, now, fireAt, options.activeMinutes, self.moduleStartedAt, options.catchUp) !== null
		})
	},

	startScheduleInterval: function () {
		let self = this
		self.stopScheduleInterval()

		self.refreshSchedule()
		// Check the conditions every 10 seconds; this also refreshes the cache when it's due
		self.SCHEDULE_CHECK_INTERVAL = setInterval(() => self.updateScheduleState(), 10 * 1000)
	},

	stopScheduleInterval: function () {
		let self = this
		clearInterval(self.SCHEDULE_CHECK_INTERVAL)
		self.SCHEDULE_CHECK_INTERVAL = null
	},

	/* Loads the plan note category names (for the filter dropdowns). One request per service type, at startup. */
	loadPlanNoteCategories: async function () {
		let self = this
		const serviceTypes = (self.currentState.internal.services_list || []).filter((s) => s.id && s.id !== '')
		const names = new Map()
		for (const st of serviceTypes) {
			try {
				const result = await self.doRest('GET', `${baseAPIUrl}/service_types/${st.id}/plan_note_categories?per_page=100`, {})
				for (const c of result.data || []) {
					const name = (c.attributes?.name || '').trim()
					if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name)
				}
			} catch (message) {
				self.log('warn', `Could not get plan note categories for ${st.label}: ${message}`)
			}
		}
		const choices = [...names.values()].sort((a, b) => a.localeCompare(b)).map((n) => ({ id: n, label: n }))
		if (JSON.stringify(choices) !== JSON.stringify(self.PLAN_NOTE_CATEGORY_CHOICES)) {
			self.PLAN_NOTE_CATEGORY_CHOICES = choices
			self.initActions()
			self.initFeedbacks()
		}
	},

	/* ---- Control helpers for the "Any Service Type" actions ---- */

	/* Takes control of a plan if we don't already have it. Skips the check (0 requests) when we took control of
	   this plan earlier, unless `force`. Unlike takeControl, this rejects on errors. */
	ensureControl: async function (serviceTypeId, planId, force = false) {
		let self = this
		const key = `${serviceTypeId}/${planId}`
		if (!force && self.controlledPlanKey === key && self.currentState.internal.currentController) {
			return
		}

		const liveUrl = `${baseAPIUrl}/service_types/${serviceTypeId}/plans/${planId}/live`
		const toggleUrl = liveUrl + '/toggle_control'

		const live = await self.doRest('GET', liveUrl, {})
		const controller = live?.data?.links?.controller ?? null

		if (controller === null) {
			const result = await self.doRest('POST', toggleUrl, {})
			self.currentState.internal.currentController = result?.data?.links?.controller ?? null
		} else if (controller !== self.currentState.internal.currentController) {
			// Someone else has control: release it, then take it
			await self.doRest('POST', toggleUrl, {})
			const result = await self.doRest('POST', toggleUrl, {})
			self.currentState.internal.currentController = result?.data?.links?.controller ?? null
		}
		self.controlledPlanKey = key
	},

	/* Next / previous / reset with control. If it fails (e.g. someone else took control in the meantime),
	   checks control properly and tries once more. */
	controlPlanWithControl: async function (serviceTypeId, planId, direction) {
		let self = this
		try {
			await self.ensureControl(serviceTypeId, planId)
			await self.controlLiveAsync(serviceTypeId, planId, direction)
		} catch (message) {
			self.log('debug', `First attempt failed (${message}); checking control and retrying.`)
			self.controlledPlanKey = null
			await self.ensureControl(serviceTypeId, planId, true)
			await self.controlLiveAsync(serviceTypeId, planId, direction)
		}
	},

	getServiceIdFromPlanId: function (planId) {
		let self = this
		let serviceTypeId = null

		try {
			let planObj = self.currentState.internal.plans_list.find((p) => p.id === planId)
			if (planObj) {
				if (planObj.serviceTypeId) {
					serviceTypeId = planObj.serviceTypeId
				}
			}
		} catch (error) {
			self.log('error', 'Error getting Service Type Id from Plan Id: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error getting Service Type Id from Plan Id: ' + error)
		} finally {
			return serviceTypeId
		}
	},

	startInterval: function () {
		let self = this

		if (self.INTERVAL) {
			clearInterval(self.INTERVAL)

			if (self.config.verbose == true && self.config.polling == true) {
				self.log('debug', 'Starting Update Interval.')
			}
		}

		try {
			if (self.config.polling == true) {
				if (self.lastServiceTypeId && self.lastPlanId) {
					self.pollingStartedAt = Date.now()
					self.INTERVAL = setInterval(function () {
						if (self.rateGuard.isBusy(Date.now())) {
							if (self.config.verbose) self.log('debug', 'Planning Center is busy; skipping this poll.')
							return
						}
						self.getCurrentLive()
						self.refreshSlowLiveData(true)
					}, self.config.pollingRate)
				} else {
					self.log(
						'error',
						'Cannot start polling because we do not know what plan is being controlled yet. Start controlling a plan first.'
					)
				}
			} else {
				self.getCurrentLive()
				self.refreshSlowLiveData(false)
			}
		} catch (error) {
			self.log('error', 'Error starting interval: ' + error)
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error starting interval: ' + error)
		}
	},

	/* Item note categories and team positions rarely change during a service: read them when the
	   plan changes, otherwise at most once a minute. */
	refreshSlowLiveData: function (includeCategories) {
		let self = this
		const now = Date.now()
		if (
			includeCategories &&
			(self.slowData.categoriesServiceTypeId !== self.lastServiceTypeId || now - self.slowData.categoriesAt >= MINUTE)
		) {
			self.getItemNoteCategories().catch(function (message) {
				self.log('warn', 'Error getting item note categories: ' + message)
			})
		}
		if (self.slowData.teamPlanId !== self.lastPlanId || now - self.slowData.teamAt >= MINUTE) {
			self.getTeamPositions()
		}
	},

	stopInterval: function () {
		let self = this

		if (self.INTERVAL) {
			clearInterval(self.INTERVAL)
			self.INTERVAL = null
		}

		if (self.ITEM_TIME_REMAINING_INTERVAL) {
			clearInterval(self.ITEM_TIME_REMAINING_INTERVAL)
			self.ITEM_TIME_REMAINING_INTERVAL = null
		}
	},

	getTeamPositions: function () {
		let self = this

		try {
			let serviceTypeId = self.lastServiceTypeId
			let planId = self.lastPlanId

			if (serviceTypeId && planId) {
				let url = `${baseAPIUrl}/service_types/${serviceTypeId}/plans/${planId}/team_members?include=person,team&per_page=100`

				self.slowData.teamPlanId = planId
				self.slowData.teamAt = Date.now()

				if (self.config.verbose) {
					self.log('debug', 'Getting Team Positions data...')
				}

				self
					.doRest('GET', url, {})
					.then(function (result) {
						self.processTeamPositions(result)
					})
					.catch(function (message) {
						self.log('warn', 'Error Getting Team Positions: ' + message)
					})
			} else {
				//we can't get the current team and position data because we don't know what plan they are controlling
			}
		} catch (error) {
			self.log('warn', 'Error getting current team/position data: ' + error)
		}
	},

	processTeamPositions: function (result) {
		let self = this

		try {
			const { data, included } = result
			const newScheduledPeople = []
			const positionCounters = {} // now keyed by team and position

			// Process each person from the result data
			const people = Array.isArray(data) ? data : []
			people.forEach((person) => {
				// Skip entries without a person (e.g. an unfilled position)
				const personId = person.relationships?.person?.data?.id
				if (!personId) return
				const personName = person.attributes?.name || ''
				const teamId = person.relationships?.team?.data?.id || ''
				const team = (included || []).find((res) => res.type === 'Team' && res.id === teamId)
				const teamName = team?.attributes?.name || ''
				const teamNameId = teamName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()
				const positionName = person.attributes?.team_position_name || ''
				const positionNameId = positionName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()

				// Create a composite key that includes both team and position
				const compositeKey = `${teamNameId}-${positionNameId}`
				positionCounters[compositeKey] = (positionCounters[compositeKey] || 0) + 1

				const personObj = {
					id: `${compositeKey}-${positionCounters[compositeKey]}`, // Unique display ID
					personId, // unique identifier from the data
					name: personName,
					teamId,
					teamName,
					teamNameId,
					positionName,
					status: person.attributes.status, // Only property we care about for change comparison
					photoThumbnail: person.attributes.photo_thumbnail,
				}

				newScheduledPeople.push(personObj)

				// Asynchronously fetch the person photo (not used in core comparison)
				if (personObj.photoThumbnail && personObj.photoThumbnail.length > 0) {
					self
						.getPersonPhoto(personObj.photoThumbnail)
						.then(function (result) {
							if (result) {
								personObj.photo = result
							}
						})
						.catch(function (message) {
							self.log('error', 'Error getting person photo: ' + message)
						})
				} else {
					personObj.photo = null
				}
			})

			// Sort newScheduledPeople by teamName and then by positionName
			newScheduledPeople.sort((a, b) => {
				const teamDiff = a.teamName.localeCompare(b.teamName)
				if (teamDiff !== 0) return teamDiff
				return a.positionName.localeCompare(b.positionName)
			})

			// Create a summary mapping personId to status for the new data
			const newSummary = {}
			newScheduledPeople.forEach((p) => {
				newSummary[p.personId] = p.status
			})

			// Create the summary for the previously stored scheduledPeople
			const oldSummary = {}
			;(self.scheduledPeople || []).forEach((p) => {
				oldSummary[p.personId] = p.status
			})

			// Compare the two summaries to see if any person has been added, removed, or if their status changed.
			const summariesEqual = (a, b) => {
				const aKeys = Object.keys(a).sort()
				const bKeys = Object.keys(b).sort()
				if (aKeys.length !== bKeys.length) return false
				for (let i = 0; i < aKeys.length; i++) {
					if (aKeys[i] !== bKeys[i] || a[aKeys[i]] !== b[bKeys[i]]) {
						return false
					}
				}
				return true
			}

			const coreChanged = !summariesEqual(newSummary, oldSummary)

			// Build POSITION_CHOICES for feedbacks.
			const newChoicesPositions = []
			const choicesCounters = {}
			newScheduledPeople.forEach((person) => {
				const teamNameId = person.teamName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()
				const positionNameId = person.positionName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()
				const compositeKey = `${teamNameId}-${positionNameId}`
				choicesCounters[compositeKey] = (choicesCounters[compositeKey] || 0) + 1
				const id = `${compositeKey}-${choicesCounters[compositeKey]}`
				const label =
					`${person.teamName} - ${person.positionName}` +
					(choicesCounters[compositeKey] > 1 ? ` (${choicesCounters[compositeKey]})` : '')
				newChoicesPositions.push({ id, label })
			})

			newChoicesPositions.sort((a, b) => a.label.localeCompare(b.label))

			// Compare choices arrays (simple string comparison is sufficient for simple objects)
			const choicesChanged = JSON.stringify(newChoicesPositions) !== JSON.stringify(self.CHOICES_POSITIONS || [])

			// Only update if core data or choices have changed
			if (coreChanged || choicesChanged) {
				self.scheduledPeople = newScheduledPeople
				self.CHOICES_POSITIONS =
					newScheduledPeople.length > 0
						? newChoicesPositions
						: [{ id: 'scheduled_no_people', label: 'No people scheduled' }]

				//build CHOICES_TEAMS based on the unique team names
				const uniqueTeams = new Set()
				newScheduledPeople.forEach((person) => {
					uniqueTeams.add(person.teamName)
				})
				const newChoicesTeams = Array.from(uniqueTeams).map((team) => ({
					id: team.replace(/[^a-zA-Z0-9]/g, '').toLowerCase(),
					label: team,
				}))
				newChoicesTeams.sort((a, b) => a.label.localeCompare(b.label))
				self.CHOICES_TEAMS =
					newChoicesTeams.length > 0 ? newChoicesTeams : [{ id: 'scheduled_no_teams', label: 'No teams scheduled' }]

				self.initVariables()
				self.initFeedbacks()
				self.initPresets()
			}

			self.checkVariables()
			self.checkFeedbacks()
		} catch (error) {
			self.log('warn', 'Error processing team positions: ' + error)
		}
	},

	/* Returns a person's photo (base64 PNG). Photos are cached by their web address, so polling doesn't
	   download and convert every photo again each time. A new photo in PCO gets a new address and is
	   downloaded right away; cached photos are also re-downloaded after 12 hours, and a failed download
	   is retried after 10 minutes. */
	async getPersonPhoto(personPhotoUrl) {
		let self = this
		const now = Date.now()

		const cached = self.photoCache.get(personPhotoUrl)
		if (cached && now < cached.expiresAt) {
			// Move to the end so the least recently used photos are dropped first
			self.photoCache.delete(personPhotoUrl)
			self.photoCache.set(personPhotoUrl, cached)
			return cached.promise
		}

		// Store the promise itself so simultaneous requests for the same photo share one download
		const entry = { promise: self.downloadPersonPhoto(personPhotoUrl), expiresAt: now + 12 * 60 * MINUTE }
		self.photoCache.delete(personPhotoUrl)
		self.photoCache.set(personPhotoUrl, entry)
		entry.promise.then(function (result) {
			if (result === null) entry.expiresAt = Math.min(entry.expiresAt, Date.now() + 10 * MINUTE)
		})

		while (self.photoCache.size > 200) {
			self.photoCache.delete(self.photoCache.keys().next().value)
		}

		return entry.promise
	},

	/* Downloads a photo and converts it to base64 PNG. Resolves to null on failure. */
	async downloadPersonPhoto(personPhotoUrl) {
		let self = this
		try {
			const response = await fetch(personPhotoUrl)
			if (!response.ok) {
				self.log('error', `Error getting person photo: ${response.status} ${response.statusText}`)
				return null
			}
			const arrayBuffer = await response.arrayBuffer()
			let buffer = Buffer.from(arrayBuffer)

			// Optionally, use file-type to detect the image format
			const fileType = await import('file-type').then((module) => module.fileTypeFromBuffer(buffer))
			if (fileType && fileType.ext !== 'png') {
				// Convert non-PNG images (like JPEG) to PNG using Jimp
				const image = await Jimp.read(buffer)
				buffer = await image.getBuffer('image/png')
			}

			return self.bufferToBase64(buffer)
		} catch (error) {
			self.log('error', `Error getting person photo: ${error.message}`)
			return null
		}
	},

	// Convert a Buffer to a base64 string
	bufferToBase64: function (buffer) {
		return buffer.toString('base64')
	},

	/***** This doesn't work so I commented it out for possible future fix. Need to be able to authenticate as an actual user, not just an API account. ******/
	/*sendChatMessage: function(serviceTypeId, planId, message) {
		let self = this;

		let body = {
			message: message,
			ministry_id: serviceTypeId
		}

		let chat_url = `https://services.planningcenteronline.com/live/${planId}/chat_messages.json`;

		console.log('chat url: ' + chat_url);

		self.doRest('POST', chat_url, body)
		.then(function (result) {
			resolve(result);
		})
		.catch(function (message) {
			self.log('error', 'Error sending chat message: ' + message);
			self.updateStatus(InstanceStatus.ConnectionFailure, 'Error sending chat message: '  + message);
		});
	}*/
}
