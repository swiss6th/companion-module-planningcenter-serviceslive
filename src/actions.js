const { InstanceStatus } = require('@companion-module/base')
const { filterOptionFields } = require('./planfilter')

module.exports = {
	initActions() {
		let self = this // required to have reference to outer `this`
		let actions = {}

		actions.nextitem = {
			name: 'Go to Next Item',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Plan',
					id: 'planid',
					default: self.currentState.internal.plans_list[0].id,
					choices: self.currentState.internal.plans_list,
					tooltip: 'PCO Service Plan to control.',
				},
			],
			callback: async function (event) {
				let serviceTypeId = self.getServiceIdFromPlanId(event.options.planid)
				let planId = event.options.planid

				self
					.takeControl(serviceTypeId, planId)
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok)
						self.controlLive(serviceTypeId, planId, 'next')
					})
					.catch(function (message) {
						self.log('error', 'Error Going to Next Item: ' + message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.previousitem = {
			name: 'Go to Previous Item',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Plan',
					id: 'planid',
					default: self.currentState.internal.plans_list[0].id,
					choices: self.currentState.internal.plans_list,
					tooltip: 'PCO Service Plan to control.',
				},
			],
			callback: async function (event) {
				let serviceTypeId = self.getServiceIdFromPlanId(event.options.planid)
				let planId = event.options.planid

				self
					.takeControl(serviceTypeId, planId)
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok)
						self.controlLive(serviceTypeId, planId, 'previous')
					})
					.catch(function (message) {
						self.log('error', 'Error going to Previous Item: ' + message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		//reset live times
		actions.resetLiveTimes = {
			name: 'Reset Live Times',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Plan',
					id: 'planid',
					default: self.currentState.internal.plans_list[0].id,
					choices: self.currentState.internal.plans_list,
					tooltip: 'PCO Service Plan to control.',
				},
			],
			callback: async function (event) {
				let serviceTypeId = self.getServiceIdFromPlanId(event.options.planid)
				let planId = event.options.planid

				self
					.takeControl(serviceTypeId, planId)
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok)
						self.controlLive(serviceTypeId, planId, 'reset')
					})
					.catch(function (message) {
						self.log('error', 'Error Resetting Live Times: ' + message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.nextitem_inservicetype = {
			name: 'Go to Next Item of Next Plan in Selected Service Type',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Service Type',
					id: 'servicetypeid',
					default: self.currentState.internal.services_list[0].id,
					choices: self.currentState.internal.services_list,
					tooltip: 'PCO Service Type',
				},
			],
			callback: async function (event) {
				//get the next plan id in the service type, then do the normal requests (take control, advance)
				let serviceTypeId = event.options.servicetypeid
				self
					.getPlanIdOfServiceType(serviceTypeId)
					.then(function (planId) {
						self.lastPlanId = planId
						self.startInterval()

						self
							.takeControl(serviceTypeId, planId)
							.then(function (result) {
								self.updateStatus(InstanceStatus.Ok)
								self.controlLive(serviceTypeId, planId, 'next')
							})
							.catch(function (message) {
								self.log('error', 'Error going to Next Item: ' + message)
								self.updateStatus(InstanceStatus.UnknownError, message)
							})
					})
					.catch(function (message) {
						self.log('error', 'Error getting Plan Id from Service Type: ' + message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.previousitem_inservicetype = {
			name: 'Go to Previous Item of Next Plan in Selected Service Type',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Service Type',
					id: 'servicetypeid',
					default: self.currentState.internal.services_list[0].id,
					choices: self.currentState.internal.services_list,
					tooltip: 'PCO Service Type',
				},
			],
			callback: async function (event) {
				let serviceTypeId = event.options.servicetypeid
				self
					.getPlanIdOfServiceType(serviceTypeId)
					.then(function (planId) {
						self
							.takeControl(serviceTypeId, planId)
							.then(function (result) {
								self.updateStatus(InstanceStatus.Ok)
								self.controlLive(serviceTypeId, planId, 'previous')
							})
							.catch(function (message) {
								self.log('error', 'Error going to Previous Item: ' + message)
								self.updateStatus(InstanceStatus.UnknownError, message)
							})
					})
					.catch(function (message) {
						self.log('error', 'Error getting Plan Id from Service Type: ' + message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.resetLiveTimes_inservicetype = {
			name: 'Reset Live Times in Selected Service Type',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Service Type',
					id: 'servicetypeid',
					default: self.currentState.internal.services_list[0].id,
					choices: self.currentState.internal.services_list,
					tooltip: 'PCO Service Type',
				},
			],
			callback: async function (event) {
				let serviceTypeId = event.options.servicetypeid
				self
					.getPlanIdOfServiceType(serviceTypeId)
					.then(function (planId) {
						self
							.takeControl(serviceTypeId, planId)
							.then(function (result) {
								self.updateStatus(InstanceStatus.Ok)
								self.controlLive(serviceTypeId, planId, 'reset')
							})
							.catch(function (message) {
								self.log('error', 'Error Resetting Live Times: ' + message)
								self.updateStatus(InstanceStatus.UnknownError, message)
							})
					})
					.catch(function (message) {
						self.log('error', 'Error getting Plan Id from Service Type: ' + message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		// ---- Next plan across all (or the selected) service types ----

		const abandonOption = {
			type: 'number',
			label: 'Ignore an unfinished service this many minutes after its scheduled end',
			id: 'abandonMinutes',
			default: 60,
			min: 0,
			max: 1440,
			tooltip:
				'A service that is still running in LIVE stays in control (even past the next service\'s start time) until this many minutes after its own scheduled end. After that, it is treated as forgotten and the next service is used instead.',
		}

		const serviceTypeChoices = (self.currentState.internal.services_list || []).filter((s) => s.id && s.id !== '')
		const anyTypeOptions = [abandonOption, ...filterOptionFields(serviceTypeChoices, self.PLAN_NOTE_CATEGORY_CHOICES || [])]

		const reportError = function (what, message) {
			self.log('error', `Error ${what}: ${message}`)
			self.updateStatus(InstanceStatus.UnknownError, String(message))
		}

		const controlNextPlanAnyServiceType = async function (event, direction) {
			const what = { next: 'going to Next Item', previous: 'going to Previous Item', reset: 'resetting Live Times' }
			try {
				// 'reset' uses the same plan as 'next', so a service that already ended is never reset
				const choice = await self.getNextPlanAnyServiceType(direction === 'previous' ? 'previous' : 'next', event.options)

				// A leftover test run (LIVE times recorded long before the planned start) can leave LIVE
				// at the end of the service, so Next would do nothing. Clear it if allowed, otherwise say so.
				const staleAt = direction === 'reset' ? null : self.staleTestRunAt(choice.planId)
				if (staleAt !== null) {
					const when = new Date(staleAt).toLocaleString()
					if (self.config.clearStaleTestRuns) {
						self.log('info', `Clearing LIVE times left by a test run on ${when} from ${choice.label} before starting it.`)
						await self.controlPlanWithControl(choice.serviceTypeId, choice.planId, 'reset')
						await self.fetchPlanTimes(choice.planId)
					} else {
						self.log(
							'warn',
							`${choice.label} still has LIVE times from a test run on ${when}. If it doesn't start at the first item, ` +
								'press "Reset Live Times of Next Plan (Any Service Type)" once, or turn on "Automatically clear leftover test runs" in the connection settings.'
						)
					}
				}

				await self.controlPlanWithControl(choice.serviceTypeId, choice.planId, direction)
				if (direction === 'reset') {
					if (self.lastAnyTypePlan && self.lastAnyTypePlan.planId === choice.planId) self.lastAnyTypePlan = null
				} else {
					self.lastAnyTypePlan = { planId: choice.planId, serviceTypeId: choice.serviceTypeId, at: Date.now() }
				}
				self.updateStatus(InstanceStatus.Ok)
			} catch (message) {
				reportError(what[direction], message)
			}
		}

		actions.nextitem_anyservicetype = {
			name: 'Go to Next Item of Next Plan (Any Service Type)',
			description:
				'Advances the plan that is running in LIVE right now, or, if none is running, the next plan scheduled to start, across every Service Type that passes the plan filter.',
			options: anyTypeOptions,
			callback: async function (event) {
				await controlNextPlanAnyServiceType(event, 'next')
			},
		}

		actions.previousitem_anyservicetype = {
			name: 'Go to Previous Item of Next Plan (Any Service Type)',
			description:
				'Goes back one item in the plan that is running in LIVE right now. If none is running, steps back into a service that ended within the last hour; otherwise uses the next plan scheduled to start.',
			options: anyTypeOptions,
			callback: async function (event) {
				await controlNextPlanAnyServiceType(event, 'previous')
			},
		}

		actions.resetLiveTimes_anyservicetype = {
			name: 'Reset Live Times of Next Plan (Any Service Type)',
			description:
				'Resets the LIVE times of the plan that is running right now, or, if none is running, the next plan scheduled to start. A service that has already ended is never chosen, so its recorded times are kept.',
			options: anyTypeOptions,
			callback: async function (event) {
				await controlNextPlanAnyServiceType(event, 'reset')
			},
		}

		actions.takecontrol_anyservicetype = {
			name: 'Take Control of Next Plan (Any Service Type)',
			description:
				'Takes control of the plan that is running in LIVE right now, or the next plan to start, without advancing it.',
			options: anyTypeOptions,
			callback: async function (event) {
				try {
					const choice = await self.getNextPlanAnyServiceType('next', event.options)
					await self.ensureControl(choice.serviceTypeId, choice.planId, true)
					self.lastServiceTypeId = choice.serviceTypeId
					self.lastPlanId = choice.planId
					self.updateStatus(InstanceStatus.Ok)
					self.getTeamPositions()
					self.checkVariables()
					self.startInterval()
				} catch (message) {
					reportError('taking control', message)
				}
			},
		}

		actions.releasecontrol_anyservicetype = {
			name: 'Release Control of Next Plan (Any Service Type)',
			description:
				'Releases control of the plan that is running in LIVE right now. If none is running, releases a service that ended within the last hour; otherwise the next plan scheduled to start.',
			options: anyTypeOptions,
			callback: async function (event) {
				try {
					// Uses the "previous" rules so a service that just ended is the one released.
					const choice = await self.getNextPlanAnyServiceType('previous', event.options)
					if (self.controlledPlanKey === `${choice.serviceTypeId}/${choice.planId}`) {
						self.controlledPlanKey = null
					}
					self
						.releaseControl(choice.serviceTypeId, choice.planId)
						.then(function () {
							self.updateStatus(InstanceStatus.Ok)
						})
						.catch(function (message) {
							reportError('releasing control', message)
						})
				} catch (message) {
					reportError('releasing control', message)
				}
			},
		}

		actions.setPlanIdForPolling_anyservicetype = {
			name: 'Set Plan for Polling to Next Plan (Any Service Type)',
			description:
				'Points the variables/feedbacks at the plan that is running now, or the next plan to start, without advancing it.',
			options: anyTypeOptions,
			callback: async function (event) {
				try {
					const choice = await self.getNextPlanAnyServiceType('next', event.options)
					self.lastServiceTypeId = choice.serviceTypeId
					self.lastPlanId = choice.planId
					self.getTeamPositions()
					self.checkVariables()
					self.startInterval()
				} catch (message) {
					reportError('setting the plan for polling', message)
				}
			},
		}

		actions.refresh_schedule = {
			name: 'Refresh Service Schedule (Pre/Post-Service Triggers)',
			description:
				'Re-reads plans and plan notes from PCO now. This also happens automatically (every minute around services, every 15 minutes otherwise).',
			options: [],
			callback: async function () {
				// Mark plan notes as stale so they're re-read (they stay usable until then)
				for (const entry of self.noteCache.values()) entry.fetchedAt = 0
				await self.refreshSchedule(true)
			},
		}

		actions.nextitem_specific = {
			name: 'Go to Next Item of a Specific Plan',
			options: [
				{
					type: 'textinput',
					label: 'PCO Service Type Id',
					id: 'servicetypeid',
					tooltip: 'PCO Service Type Id.',
					useVariables: true,
				},
				{
					type: 'textinput',
					label: 'PCO Plan Id',
					id: 'planid',
					tooltip: 'PCO Plan Id.',
					useVariables: true,
				},
			],
			callback: async function (event) {
				let serviceTypeId = await self.parseVariablesInString(event.options.servicetypeid)
				let planId = await self.parseVariablesInString(event.options.planid)

				self
					.takeControl(serviceTypeId, planId)
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok)
						self.controlLive(serviceTypeId, planId, 'next')
					})
					.catch(function (message) {
						self.log('error', 'Error going to Next Item: ' + message)
						self.log('debug', 'Are the Service Type Id and Plan Id valid?')
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.previousitem_specific = {
			name: 'Go to Previous Item of a Specific Plan',
			options: [
				{
					type: 'textinput',
					label: 'PCO Service Type Id',
					id: 'servicetypeid',
					tooltip: 'PCO Service Type Id to control.',
					useVariables: true,
				},
				{
					type: 'textinput',
					label: 'PCO Plan Id',
					id: 'planid',
					tooltip: 'PCO Plan Id to control.',
					useVariables: true,
				},
			],
			callback: async function (event) {
				let serviceTypeId = await self.parseVariablesInString(event.options.servicetypeid)
				let planId = await self.parseVariablesInString(event.options.planid)

				self
					.takeControl(serviceTypeId, planId)
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok)
						self.controlLive(serviceTypeId, planId, 'previous')
					})
					.catch(function (message) {
						self.log('error', 'Error going to Previous Item: ' + message)
						self.log('debug', 'Are the Service Type Id and Plan Id valid?')
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.resetLiveTimes_specific = {
			name: 'Reset Live Times of a Specific Plan',
			options: [
				{
					type: 'textinput',
					label: 'PCO Service Type Id',
					id: 'servicetypeid',
					tooltip: 'PCO Service Type Id to control.',
					useVariables: true,
				},
				{
					type: 'textinput',
					label: 'PCO Plan Id',
					id: 'planid',
					tooltip: 'PCO Plan Id to control.',
					useVariables: true,
				},
			],
			callback: async function (event) {
				let serviceTypeId = await self.parseVariablesInString(event.options.servicetypeid)
				let planId = await self.parseVariablesInString(event.options.planid)

				self
					.takeControl(serviceTypeId, planId)
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok)
						self.controlLive(serviceTypeId, planId, 'reset')
					})
					.catch(function (message) {
						self.log('error', 'Error Resetting Live Times: ' + message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.takecontrol = {
			name: 'Take Control',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Plan',
					id: 'planid',
					default: self.currentState.internal.plans_list[0].id,
					choices: self.currentState.internal.plans_list,
					tooltip: 'PCO Service Plan to control.',
				},
			],
			callback: async function (event) {
				let serviceTypeId = self.getServiceIdFromPlanId(event.options.planid)
				let planId = event.options.planid

				self
					.takeControl(serviceTypeId, planId)
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok)
					})
					.catch(function (message) {
						self.log('error', message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.releasecontrol = {
			name: 'Release Control',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Plan',
					id: 'planid',
					default: self.currentState.internal.plans_list[0].id,
					choices: self.currentState.internal.plans_list,
					tooltip: 'PCO Service Plan to control.',
				},
			],
			callback: async function (event) {
				let serviceTypeId = self.getServiceIdFromPlanId(event.options.planid)
				let planId = event.options.planid

				self
					.releaseControl(serviceTypeId, planId)
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok)
					})
					.catch(function (message) {
						self.log('error', message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.takecontrol_specific = {
			name: 'Take Control of a Specific Plan',
			options: [
				{
					type: 'textinput',
					label: 'PCO Service Type Id',
					id: 'servicetypeid',
					tooltip: 'PCO Service Type Id to control.',
				},
				{
					type: 'textinput',
					label: 'PCO Plan Id',
					id: 'planid',
					tooltip: 'PCO Plan Id to control.',
				},
			],
			callback: async function (event) {
				let serviceTypeId = await self.parseVariablesInString(event.options.servicetypeid)
				let planId = await self.parseVariablesInString(event.options.planid)

				self
					.takeControl(serviceTypeId, planId)
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok)
					})
					.catch(function (message) {
						self.log('error', message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.releasecontrol_specific = {
			name: 'Release Control of a Specific Plan',
			options: [
				{
					type: 'textinput',
					label: 'PCO Service Type Id',
					id: 'servicetypeid',
					tooltip: 'PCO Service Type Id to control.',
				},
				{
					type: 'textinput',
					label: 'PCO Plan Id',
					id: 'planid',
					tooltip: 'PCO Plan Id to control.',
				},
			],
			callback: async function (event) {
				let serviceTypeId = await self.parseVariablesInString(event.options.servicetypeid)
				let planId = await self.parseVariablesInString(event.options.planid)

				self
					.releaseControl(serviceTypeId, planId)
					.then(function (result) {
						self.updateStatus(InstanceStatus.Ok)
					})
					.catch(function (message) {
						self.log('error', message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.takecontrol_inservicetype = {
			name: 'Take Control of Next Plan in Selected Service Type',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Service Type',
					id: 'servicetypeid',
					default: self.currentState.internal.services_list[0].id,
					choices: self.currentState.internal.services_list,
					tooltip: 'PCO Service Type',
				},
			],
			callback: async function (event) {
				//get the next plan id in the service type, then do the normal requests (take control, advance)
				let serviceTypeId = event.options.servicetypeid
				self
					.getPlanIdOfServiceType(serviceTypeId)
					.then(function (planId) {
						self.lastPlanId = planId
						self.startInterval()

						self
							.takeControl(serviceTypeId, planId)
							.then(function (result) {
								self.updateStatus(InstanceStatus.Ok)
							})
							.catch(function (message) {
								self.log('error', 'Error taking control: ' + message)
								self.updateStatus(InstanceStatus.UnknownError, message)
							})
					})
					.catch(function (message) {
						self.log('error', 'Error getting Plan Id from Service Type: ' + message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.releasecontrol_inservicetype = {
			name: 'Release Control of Next Plan in Selected Service Type',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Service Type',
					id: 'servicetypeid',
					default: self.currentState.internal.services_list[0].id,
					choices: self.currentState.internal.services_list,
					tooltip: 'PCO Service Type',
				},
			],
			callback: async function (event) {
				let serviceTypeId = event.options.servicetypeid
				self
					.getPlanIdOfServiceType(serviceTypeId)
					.then(function (planId) {
						self
							.releaseControl(serviceTypeId, planId)
							.then(function (result) {
								self.updateStatus(InstanceStatus.Ok)
							})
							.catch(function (message) {
								self.log('error', 'Error releasing control: ' + message)
								self.updateStatus(InstanceStatus.UnknownError, message)
							})
					})
					.catch(function (message) {
						self.log('error', 'Error getting Plan Id from Service Type: ' + message)
						self.updateStatus(InstanceStatus.UnknownError, message)
					})
			},
		}

		actions.setPlanIdForPolling = {
			name: 'Set Plan Id for Polling',
			description:
				'Sets the Plan Id to use for polling. This will be set automatically when you control a plan, but this is useful if you are not controlling a plan and want to poll a specific plan.',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Plan',
					id: 'planid',
					default: self.currentState.internal.plans_list[0].id,
					choices: self.currentState.internal.plans_list,
					tooltip: 'PCO Service Plan to control.',
				},
			],
			callback: async function (event) {
				let serviceTypeId = self.getServiceIdFromPlanId(event.options.planid)
				let planId = event.options.planid

				self.lastServiceTypeId = serviceTypeId
				self.lastPlanId = planId

				self.getTeamPositions()

				self.checkVariables()

				self.startInterval()
			},
		}

		actions.setPlanIdForPolling_specific = {
			name: 'Set Plan Id for Polling (Specific Plan Id)',
			description:
				'Sets the Plan Id to use for polling. This will be set automatically when you control a plan, but this is useful if you are not controlling a plan and want to poll a specific plan.',
			options: [
				{
					type: 'textinput',
					label: 'PCO Plan Id',
					id: 'planid',
					tooltip: 'PCO Plan Id to use.',
				},
			],
			callback: async function (event) {
				let planId = await self.parseVariablesInString(event.options.planid)
				let serviceTypeId = self.getServiceIdFromPlanId(planId)

				self.lastServiceTypeId = serviceTypeId
				self.lastPlanId = planId

				self.getTeamPositions()

				self.checkVariables()

				self.startInterval()
			},
		}

		actions.restart_interval = {
			name: 'Restart Interval',
			description: 'Restarts the internal timer that request new data from PCO periodically.',
			options: [],
			callback: async function (event) {
				self.startInterval()
			},
		}

		actions.stop_interval = {
			name: 'Stop Interval',
			description: 'Stops the internal timer that request new data from PCO periodically.',
			options: [],
			callback: async function (event) {
				self.stopInterval()
			},
		}

		/*actions.send_chat_message = {
			name: 'Send Chat Message',
			description: 'Sends a chat message to the PCO Live Chat.',
			options: [
				{
					type: 'dropdown',
					label: 'PCO Service Type',
					id: 'servicetypeid',
					default: self.currentState.internal.services_withorg_list[0].id,
					choices: self.currentState.internal.services_withorg_list,
					tooltip: 'PCO Service Type to send the message to.'
				},
				{
					type: 'textinput',
					label: 'Message',
					id: 'message',
					default: 'Hello World!',
					tooltip: 'Message to send to the PCO Live Chat.'
				}
			],
			callback: async function(event) {
				let serviceTypeId = event.options.servicetypeid;

				
				if (serviceTypeId !== '0') {
					self.getPlanIdOfServiceType(serviceTypeId)
					.then(function (planId) {
						self.sendChatMessage(event.options.servicetypeid, planId, event.options.message);
					})
					.catch(function (message) {
						self.log('error', 'Error getting Plan Id from Service Type for Chat: ' + message);
						self.updateStatus(InstanceStatus.UnknownError, message);
					});
				}
				else {
					//if serviceTypeId is zero, we are sending the message to the entire organization, so just get the first plan id
					self.sendChatMessage('0', self.currentState.internal.plans_list[1].id, event.options.message);
				}				
			}
		};*/

		self.setActionDefinitions(actions)
	},
}
