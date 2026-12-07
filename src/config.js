const { Regex } = require('@companion-module/base')
const { filterConfigFields } = require('./planfilter')

module.exports = {
	getConfigFields() {
		const serviceTypeChoices = (this.currentState?.internal?.services_list || []).filter((s) => s.id && s.id !== '')
		const noteCategoryChoices = this.PLAN_NOTE_CATEGORY_CHOICES || []

		return [
			{
				type: 'static-text',
				id: 'info',
				width: 12,
				label: 'Information',
				value: 'This module will control PCO Live for your PCO Services Plan.',
			},
			{
				type: 'static-text',
				id: 'info',
				width: 12,
				label: 'Information',
				value:
					'You will need to setup a Personal Access Token in your PCO account. More info <a href="https://api.planningcenteronline.com/oauth/applications">here</a>',
			},
			{
				type: 'textinput',
				id: 'applicationid',
				label: 'Application ID',
				width: 12,
			},
			{
				type: 'textinput',
				id: 'secretkey',
				label: 'Secret Key',
				width: 12,
			},
			{
				type: 'textinput',
				id: 'parentfolder',
				label: 'Parent Folder within PCO to limit service type choices for this instance.',
				width: 3,
				default: '',
			},
			{
				type: 'textinput',
				id: 'servicetypeid',
				label: 'Restrict plans to choose from to a specific service type id for this instance.',
				width: 3,
				default: '',
			},
			{
				type: 'textinput',
				id: 'perpage',
				label: 'The number of plans to return per service type. Default is 7.',
				width: 3,
				default: 7,
				regex: Regex.NUMBER,
			},
			{
				type: 'static-text',
				id: 'info',
				width: 12,
				label: 'Polling',
				value:
					'Enabling polling will allow for better feedbacks and variables, however it may cause the API to be rate-limited.',
			},
			{
				type: 'checkbox',
				label: 'Polling',
				id: 'polling',
				width: 1,
				default: true,
			},
			{
				type: 'number',
				label: 'Polling Rate (ms)',
				id: 'pollingRate',
				tooltip:
					'The polling rate does not need to be very fast. 3000ms is recommended. A faster rate may cause the API to be rate-limited.',
				width: 2,
				min: 1000,
				max: 30000,
				default: 3000,
				required: true,
				isVisible: (configValues) => configValues.polling == true,
			},
			{
				type: 'textinput',
				id: 'servicetypeid_polling',
				label: 'Automatically start polling the next plan of a specific service type id.',
				width: 3,
				default: '',
				isVisible: (configValues) => configValues.polling == true,
			},
			{
				type: 'static-text',
				id: 'info_sessions',
				width: 12,
				label: 'Pre-Service / Post-Service Triggers',
				value:
					'Services (that pass the plan filter below) that are this close together are treated as one block, so the Pre-Service condition fires only before the first one and the Post-Service condition only after the last one.',
			},
			{
				type: 'number',
				id: 'sessionGap',
				label: 'Max gap between services in the same block (minutes)',
				tooltip:
					'From the planned end of one service to the planned start of the next. E.g. with 120, services at 8:45 and 11:15 are one block, and a 6:30 PM service starts a new one.',
				width: 4,
				min: 0,
				max: 1440,
				default: 120,
			},
			...filterConfigFields(serviceTypeChoices, noteCategoryChoices),
			{
				type: 'static-text',
				id: 'info_apiusage',
				width: 12,
				label: 'API Usage',
				value:
					'Planning Center allows 100 requests per 20 seconds per user, shared with any other scripts using the same user. This connection checks the schedule every minute only around services (every 15 minutes otherwise), stops polling after services end, and backs off when the shared limit is 70% used.',
			},
			{
				type: 'number',
				id: 'scheduleBusyMinutesBefore',
				label: 'Check the schedule every minute starting this many minutes before a block',
				tooltip:
					'Measured from the earliest time in the block\'s plans that day (e.g. Tech Call Time), or the first service if earlier. Until then, the schedule is checked every 15 minutes.',
				width: 6,
				min: 15,
				max: 720,
				default: 120,
			},
			{
				type: 'number',
				id: 'pollingAutoStopMinutes',
				label: 'Stop polling this many minutes after the controlled plan\'s block ends (0 = never)',
				tooltip:
					'Polling starts again the next time a plan is controlled or set for polling.',
				width: 6,
				min: 0,
				max: 720,
				default: 30,
			},
			{
				type: 'checkbox',
				id: 'clearStaleTestRuns',
				label: 'Automatically clear leftover test runs',
				tooltip:
					'When an "Any Service Type" Next/Previous picks a plan whose service has LIVE times recorded more than 12 hours before its planned start (e.g. a midweek test), reset those LIVE times first so the service starts from the beginning. Off: the module only logs a warning.',
				width: 6,
				default: false,
			},
			{
				type: 'checkbox',
				id: 'verbose',
				label: 'Enable Verbose Logging',
				default: false,
			},
		]
	},
}
