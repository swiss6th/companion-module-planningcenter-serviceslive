const { combineRgb } = require('@companion-module/base')
const { filterOptionFields } = require('./planfilter')

const { graphics } = require('companion-module-utils')

async function personPhoto(person, returnStatus, options) {
	if (person && person.photo) {
		//return the png64 of the person
		let png64 = person.photo

		try {
			if (returnStatus) {
				let status = person.status //C, U, D

				const photoBuffer = await graphics.parseBase64(png64, { alpha: true })

				//create the status overlay
				let statusColor = combineRgb(0, 255, 0) // Green
				if (status === 'U') {
					statusColor = combineRgb(255, 255, 0) // Yellow
				}
				if (status === 'D') {
					statusColor = combineRgb(255, 0, 0) // Red
				}

				const statusBorder = graphics.border({
					width: 224,
					height: 224,
					color: statusColor,
					size: options.borderWidth,
					opacity: options.borderOpacity,
					type: options.borderType,
					customWidth: 72,
					customHeight: 72,
				})

				//now stack them
				const stackedBuffer = graphics.stackImage([photoBuffer, statusBorder])

				//convert buffer back to png64
				const png64_new = graphics.toPNG64({ image: stackedBuffer, width: 224, height: 224 })

				return {
					png64: png64_new,
				}
			} else {
				return {
					png64: png64,
				}
			}
		} catch (error) {
			self.log('error', 'Error building feedback: ' + error)
			console.log(error)
			console.log('person', person)
		}
	}
	//if no person found return the default image
	//console.log('no person found')
	let defaultImage = ''

	return {
		png64: defaultImage,
	}
}

module.exports = {
	initFeedbacks() {
		let self = this
		const feedbacks = {}

		const colorWhite = combineRgb(255, 255, 255) // White
		const colorRed = combineRgb(255, 0, 0) // Red

		feedbacks.item_overrun = {
			type: 'boolean',
			name: 'Plan Item Time Overrun',
			description: 'Change colors based on if the current Plan Item Time has overrun',
			defaultStyle: {
				color: colorWhite,
				bgcolor: colorRed,
			},
			options: [],
			callback: async function (feedback) {
				let timeRemaining = self.currentState.dynamicVariables['plan_currentitem_time_remaining_seconds']

				if (timeRemaining < 0) {
					return true
				}

				return false
			},
		}

		feedbacks.showPersonStatus = {
			name: 'Show Person Status',
			type: 'boolean',
			defaultStyle: {
				color: colorWhite,
				bgcolor: colorRed,
			},
			options: [
				{
					type: 'dropdown',
					label: 'Person',
					id: 'person',
					default: self.CHOICES_POSITIONS[0]?.id ?? '',
					choices: self.CHOICES_POSITIONS,
				},
				{
					type: 'dropdown',
					label: 'Status',
					id: 'status',
					default: 'C',
					choices: [
						{ id: 'C', label: 'Confirmed' },
						{ id: 'U', label: 'Unconfirmed' },
						{ id: 'D', label: 'Declined' },
					],
				},
			],
			callback: async (feedback) => {
				const personId = feedback.options.person
				const status = feedback.options.status
				//find the person in the scheduledPeople array
				const person = self.scheduledPeople.find((p) => p.id === personId)
				if (person) {
					//check if the person status matches the feedback status
					if (person.status === status) {
						return true
					}
				}
				return false
			},
		}

		feedbacks.showPersonPhotoPositionName = {
			name: 'Show Person Photo based on Position Name',
			type: 'advanced',
			options: [
				{
					type: 'dropdown',
					label: 'Position',
					id: 'position',
					default: self.CHOICES_POSITIONS[0]?.id ?? '',
					choices: self.CHOICES_POSITIONS,
				},
			],
			callback: async (feedback) => {
				const position = feedback.options.position

				//find the person in the scheduledPeople array
				const person = self.scheduledPeople.find((p) => p.id === position)

				return await personPhoto(person, false, feedback.options)
			},
		}

		feedbacks.showPersonPhotoPositionNumber = {
			name: 'Show Person Photo based on Position Number',
			type: 'advanced',
			options: [
				{
					type: 'number',
					label: 'Position Number',
					id: 'positionNumber',
					default: 1,
					min: 1,
					max: 100,
					range: false,
				},
			],
			callback: async (feedback) => {
				const positionNumber = feedback.options.positionNumber

				//find the person in the scheduledPeople array
				const person = self.scheduledPeople[positionNumber - 1]

				return await personPhoto(person, false, feedback.options)
			},
		}

		feedbacks.showPersonPhotoPositionNameWithStatus = {
			name: 'Show Person Photo based on Position Name (With Status)',
			type: 'advanced',
			options: [
				{
					type: 'dropdown',
					label: 'Position',
					id: 'position',
					default: self.CHOICES_POSITIONS[0]?.id ?? '',
					choices: self.CHOICES_POSITIONS,
				},
				{
					type: 'dropdown',
					label: 'Border Type',
					id: 'borderType',
					default: 'border',
					choices: [
						{ id: 'border', label: 'Border' },
						{ id: 'top', label: 'Top' },
						{ id: 'bottom', label: 'Bottom' },
						{ id: 'right', label: 'Right' },
						{ id: 'left', label: 'Left' },
					],
				},
				{
					type: 'number',
					label: 'Border Width',
					id: 'borderWidth',
					default: 5,
					min: 0,
					max: 50,
				},
				{
					type: 'number',
					label: 'Border Opacity',
					id: 'borderOpacity',
					default: 255,
					min: 0,
					max: 255,
				},
			],
			callback: async (feedback) => {
				const position = feedback.options.position

				//find the person in the scheduledPeople array
				const person = self.scheduledPeople.find((p) => p.id === position)

				return await personPhoto(person, true, feedback.options)
			},
		}

		feedbacks.showPersonPhotoPositionNumberWithStatus = {
			name: 'Show Person Photo based on Position Number (With Status)',
			type: 'advanced',
			options: [
				{
					type: 'number',
					label: 'Position Number',
					id: 'positionNumber',
					default: 1,
					min: 1,
					max: 100,
					range: false,
				},
				{
					type: 'dropdown',
					label: 'Border Type',
					id: 'borderType',
					default: 'border',
					choices: [
						{ id: 'border', label: 'Border' },
						{ id: 'top', label: 'Top' },
						{ id: 'bottom', label: 'Bottom' },
						{ id: 'right', label: 'Right' },
						{ id: 'left', label: 'Left' },
					],
				},
				{
					type: 'number',
					label: 'Border Width',
					id: 'borderWidth',
					default: 5,
					min: 0,
					max: 25,
				},
				{
					type: 'number',
					label: 'Border Opacity',
					id: 'borderOpacity',
					default: 255,
					min: 0,
					max: 255,
				},
			],
			callback: async (feedback) => {
				const positionNumber = feedback.options.positionNumber

				//find the person in the scheduledPeople array
				const person = self.scheduledPeople[positionNumber - 1]

				return await personPhoto(person, true, feedback.options)
			},
		}

		feedbacks.showPersonStatusByPositionNumber = {
			name: 'Show Person Status based on Position Number',
			type: 'boolean',
			defaultStyle: {
				color: colorWhite,
				bgcolor: colorRed,
			},
			options: [
				{
					type: 'number',
					label: 'Position Number',
					id: 'positionNumber',
					default: 1,
					min: 1,
					max: 100,
					range: false,
				},
				{
					type: 'dropdown',
					label: 'Status',
					id: 'status',
					default: 'C',
					choices: [
						{ id: 'C', label: 'Confirmed' },
						{ id: 'U', label: 'Unconfirmed' },
						{ id: 'D', label: 'Declined' },
					],
				},
			],
			callback: async (feedback) => {
				const positionNumber = feedback.options.positionNumber
				const status = feedback.options.status

				//find the person in the scheduledPeople array
				const person = self.scheduledPeople[positionNumber - 1]
				if (person) {
					//check if the person status matches the feedback status
					if (person.status === status) {
						return true
					}
				}
				return false
			},
		}

		feedbacks.showPersonPhotoPositionNumberByTeam = {
			name: 'Show Person Photo based on Position Number by Team',
			type: 'advanced',
			options: [
				{
					type: 'dropdown',
					label: 'Team',
					id: 'team',
					default: self.CHOICES_TEAMS[0]?.id ?? '',
					choices: self.CHOICES_TEAMS,
				},
				{
					type: 'number',
					label: 'Position Number',
					id: 'positionNumber',
					default: 1,
					min: 1,
					max: 100,
					range: false,
				},
			],
			callback: async (feedback) => {
				const team = feedback.options.team
				const positionNumber = feedback.options.positionNumber

				//find the person in the scheduledPeople array
				let person = undefined

				//find the person in the scheduledPeople array, filtered by team and then use position number as index
				const people = self.scheduledPeople.filter((p) => p.teamNameId === team)
				if (people.length > 0) {
					person = people[positionNumber - 1]
				}

				return await personPhoto(person, false, feedback.options)
			},
		}

		feedbacks.showPersonPhotoPositionNumberByTeamWithStatus = {
			name: 'Show Person Photo based on Position Number by Team (With Status)',
			type: 'advanced',
			options: [
				{
					type: 'dropdown',
					label: 'Team',
					id: 'team',
					default: self.CHOICES_TEAMS[0]?.id ?? '',
					choices: self.CHOICES_TEAMS,
				},
				{
					type: 'number',
					label: 'Position Number',
					id: 'positionNumber',
					default: 1,
					min: 1,
					max: 100,
					range: false,
				},
				{
					type: 'dropdown',
					label: 'Border Type',
					id: 'borderType',
					default: 'border',
					choices: [
						{ id: 'border', label: 'Border' },
						{ id: 'top', label: 'Top' },
						{ id: 'bottom', label: 'Bottom' },
						{ id: 'right', label: 'Right' },
						{ id: 'left', label: 'Left' },
					],
				},
				{
					type: 'number',
					label: 'Border Width',
					id: 'borderWidth',
					default: 5,
					min: 0,
					max: 25,
				},
				{
					type: 'number',
					label: 'Border Opacity',
					id: 'borderOpacity',
					default: 255,
					min: 0,
					max: 255,
				},
			],
			callback: async (feedback) => {
				const team = feedback.options.team
				const positionNumber = feedback.options.positionNumber

				//find the person in the scheduledPeople array
				let person = undefined

				//find the person in the scheduledPeople array, filtered by team and then use position number as index
				const people = self.scheduledPeople.filter((p) => p.teamNameId === team)

				if (people.length > 0) {
					person = people[positionNumber - 1]
				}

				return await personPhoto(person, true, feedback.options)
			},
		}

		feedbacks.showPersonStatusPositionNumberByTeam = {
			name: 'Show Person Status based on Position Number by Team',
			type: 'boolean',
			defaultStyle: {
				color: colorWhite,
				bgcolor: colorRed,
			},
			options: [
				{
					type: 'dropdown',
					label: 'Team',
					id: 'team',
					default: self.CHOICES_TEAMS[0]?.id ?? '',
					choices: self.CHOICES_TEAMS,
				},
				{
					type: 'number',
					label: 'Position Number',
					id: 'positionNumber',
					default: 1,
					min: 1,
					max: 100,
					range: false,
				},
				{
					type: 'dropdown',
					label: 'Status',
					id: 'status',
					default: 'C',
					choices: [
						{ id: 'C', label: 'Confirmed' },
						{ id: 'U', label: 'Unconfirmed' },
						{ id: 'D', label: 'Declined' },
					],
				},
			],
			callback: async (feedback) => {
				const team = feedback.options.team
				const positionNumber = feedback.options.positionNumber
				const status = feedback.options.status

				//find the person in the scheduledPeople array
				let person = undefined

				//find the person in the scheduledPeople array, filtered by team and then use position number as index
				const people = self.scheduledPeople.filter((p) => p.teamNameId === team)

				if (people.length > 0) {
					person = people[positionNumber - 1]
				}

				if (person) {
					//check if the person status matches the feedback status
					if (person.status === status) {
						return true
					}
				}
				return false
			},
		}

		// ---- Pre-Service / Post-Service trigger conditions ----

		const namedTimeChoices =
			self.NAMED_TIME_CHOICES && self.NAMED_TIME_CHOICES.length > 0
				? self.NAMED_TIME_CHOICES
				: [{ id: 'Tech Call Time', label: 'Tech Call Time' }]

		const activeOption = {
			type: 'number',
			label: 'Stay true for (minutes)',
			id: 'activeMinutes',
			default: 5,
			min: 1,
			max: 120,
			tooltip:
				'How long the condition stays true after its fire time. A trigger set to "condition becomes true" runs once at the start of this window.',
		}

		const catchUpOption = {
			type: 'checkbox',
			label: 'Catch up if Companion was off at the fire time',
			id: 'catchUp',
			default: false,
			tooltip:
				'Off (recommended): the condition only becomes true if the fire time passes while Companion is running, so restarting Companion never runs the trigger twice, but a fire time missed while Companion was off is skipped. On: if Companion starts within the "Stay true for" window, the trigger runs late; it may run a second time if it had already run before the restart.',
		}

		// Which times form blocks: services (default), or rehearsals / other times (optionally only some names)
		const timesOptions = [
			{
				type: 'dropdown',
				label: 'Times to use',
				id: 'timesKind',
				default: 'service',
				choices: [
					{ id: 'service', label: 'Services' },
					{ id: 'rehearsal', label: 'Rehearsals' },
					{ id: 'other', label: 'Other times' },
				],
				tooltip:
					'Which plan times are grouped into blocks. E.g. Rehearsals with "Band Rehearsal" and "Choir Rehearsal" fires once before the first and once after the last rehearsal of the night.',
			},
			{
				type: 'multidropdown',
				label: 'Only these names (leave empty for all)',
				id: 'timeNames',
				default: [],
				choices: namedTimeChoices,
				allowCustom: true,
				tooltip: 'Names of the rehearsal / other times to use, matched without regard to capitals.',
				isVisible: (options) => options.timesKind === 'rehearsal' || options.timesKind === 'other',
			},
			{
				type: 'checkbox',
				label: 'Use a different max gap between times in a block',
				id: 'customGap',
				default: false,
				tooltip: 'Otherwise the connection setting "Max gap between services in the same block" is used.',
			},
			{
				type: 'number',
				label: 'Max gap between times in a block (minutes)',
				id: 'gapMinutes',
				default: 60,
				min: 0,
				max: 1440,
				isVisible: (options) => !!options.customGap,
			},
		]

		const triggerFilterOptions = filterOptionFields(
			(self.currentState.internal.services_list || []).filter((s) => s.id && s.id !== ''),
			self.PLAN_NOTE_CATEGORY_CHOICES || []
		)

		feedbacks.preservice_trigger = {
			type: 'boolean',
			name: 'Pre-Service / Pre-Rehearsal Time Reached (first of a block)',
			description:
				'Becomes true at a set time before the FIRST service (or rehearsal / other time) of each block (plans that pass the plan filter). Use as a Trigger condition to run your pre-service or pre-rehearsal actions.',
			defaultStyle: {
				color: colorWhite,
				bgcolor: combineRgb(0, 153, 0),
			},
			options: [
				...timesOptions,
				{
					type: 'dropdown',
					label: 'Measure from',
					id: 'anchor',
					default: 'service',
					choices: [
						{ id: 'service', label: 'Start of the first time in the block' },
						{ id: 'named', label: 'A named Rehearsal / Other time' },
					],
				},
				{
					type: 'dropdown',
					label: 'Time name',
					id: 'timeName',
					default: namedTimeChoices[0].id,
					choices: namedTimeChoices,
					allowCustom: true,
					tooltip:
						'Name of a Rehearsal or Other time in the plan, e.g. "Tech Call Time". Matched without regard to capitals. The earliest matching time in the block\'s plans on the same day is used.',
					isVisible: (options) => options.anchor === 'named',
				},
				{
					type: 'checkbox',
					label: 'If the named time is missing, use the start of the first time in the block',
					id: 'fallbackToService',
					default: true,
					isVisible: (options) => options.anchor === 'named',
				},
				{
					type: 'number',
					label: 'Minutes before',
					id: 'offsetMinutes',
					default: 15,
					min: 0,
					max: 720,
				},
				activeOption,
				catchUpOption,
				...triggerFilterOptions,
			],
			callback: function (feedback) {
				return self.isPreServiceActive(feedback.options, feedback.id)
			},
		}

		feedbacks.postservice_trigger = {
			type: 'boolean',
			name: 'Post-Service / Post-Rehearsal Time Reached (last of a block)',
			description:
				'Becomes true at a set time after the LAST service (or rehearsal / other time) of each block (plans that pass the plan filter). Use as a Trigger condition to run your post-service or post-rehearsal actions.',
			defaultStyle: {
				color: colorWhite,
				bgcolor: combineRgb(0, 0, 153),
			},
			options: [
				...timesOptions,
				{
					type: 'dropdown',
					label: 'Measure from',
					id: 'anchor',
					default: 'planned',
					choices: [
						{ id: 'planned', label: 'Planned end of the last service' },
						{ id: 'live', label: 'Actual end of the last service in LIVE' },
					],
					tooltip: 'Rehearsals and other times are not timed in LIVE, so they always use their planned end.',
					// LIVE only times services
					isVisible: (options) => !options.timesKind || options.timesKind === 'service',
				},
				{
					type: 'number',
					label: 'Minutes after',
					id: 'offsetMinutes',
					default: 10,
					min: 0,
					max: 720,
				},
				{
					type: 'number',
					label: 'If never ended in LIVE, fire this many minutes after the planned end (0 = never)',
					id: 'liveFallbackMinutes',
					default: 60,
					min: 0,
					max: 720,
					isVisible: (options) => options.anchor === 'live' && (!options.timesKind || options.timesKind === 'service'),
				},
				activeOption,
				catchUpOption,
				...triggerFilterOptions,
			],
			callback: function (feedback) {
				return self.isPostServiceActive(feedback.options, feedback.id)
			},
		}

		self.setFeedbackDefinitions(feedbacks)
	},
}
