// PlanningCenterOnline-Services-Live

const { InstanceBase, InstanceStatus, runEntrypoint } = require('@companion-module/base')

const UpgradeScripts = require('./src/upgrades')

const config = require('./src/config')
const api = require('./src/api')

const actions = require('./src/actions')
const variables = require('./src/variables')
const feedbacks = require('./src/feedbacks')
const presets = require('./src/presets')
const { PlanStore, RateGuard } = require('./src/planstore')

class PCOLiveInstance extends InstanceBase {
	constructor(internal) {
		super(internal)

		// Assign the methods from the listed files to this class
		Object.assign(this, {
			...config,
			...api,
			...actions,
			...variables,
			...feedbacks,
			...presets,
		})

		this.currentState = {
			internal: {
				services: [],
				plans: [],
				plan_times: [],
				services_list: [{ id: '', label: 'No Services loaded. Update instance config.' }],
				services_withorg_list: [{ id: '0', label: 'No Services loaded. Update instance config.' }],
				plans_list: [{ id: '', label: 'No Plans loaded. Update instance config.' }],
				currentController: null,
			},
			dynamicVariables: {
				orgnization_name: '',

				plan_title: '',
				plan_series: '',
				plan_times: '',
				plan_current_time: '',

				plan_index: '',
				plan_length: '',

				plan_currentitem: '',
				plan_currentitem_time_length: '',
				plan_currentitem_time_started: '',
				plan_currentitem_time_remaining: '',
				plan_currentitem_time_remaining_seconds: 0,
				plan_currentitem_key: '',

				plan_nextitem: '',
				plan_nextitem_time_length: '',
				plan_nextitem_key: '',
			},
		}

		this.lastServiceTypeId = undefined
		this.lastPlanId = undefined
		this.lastPlanItemId = undefined

		this.INTERVAL = null
		this.ITEM_TIME_REMAINING_INTERVAL = null

		// Pre/Post-Service conditions only fire for fire times that pass after this moment, so
		// restarting Companion never re-runs a trigger that already ran.
		this.moduleStartedAt = Date.now()

		this.rateGuard = new RateGuard(0.7) // tracks PCO's shared 100-requests-per-20-seconds limit
		this.planStore = new PlanStore() // cached plans + times from all service types
		this.schedule = null // unfiltered blocks built from the cache
		this.filteredScheduleCache = new Map() // blocks per filter
		this.noteCache = new Map() // planId -> { notes, fetchedAt }
		this.noteCacheVersion = 0
		this.noteFilterSeenAt = null
		this.seenTriggerFilters = new Map() // filters used by Pre/Post-Service conditions (for the refresh schedule)
		this.lastTriggerResults = new Map() // feedback id -> last Pre/Post-Service answer
		this.scheduleRefreshPromise = null
		this.lastScheduleAttemptAt = 0
		this.NAMED_TIME_CHOICES = [] // names of Rehearsal/Other times seen in plans
		this.PLAN_NOTE_CATEGORY_CHOICES = [] // plan note category names, for the filter dropdowns
		this.SCHEDULE_CHECK_INTERVAL = null

		this.lastAnyTypePlan = null // { planId, serviceTypeId, at } last plan advanced by an Any Service Type action
		this.controlledPlanKey = null // "serviceTypeId/planId" we last took control of
		this.pollingStartedAt = null
		this.slowData = { categoriesServiceTypeId: null, categoriesAt: 0, teamPlanId: null, teamAt: 0 }

		this.planItemNoteCategories = [] //array of plan item note categories for the current service type

		this.scheduledPeople = [] //array of people scheduled to the current plan being controlled
		this.photoCache = new Map() // photo address -> { promise, expiresAt }

		this.CHOICES_POSITIONS = [
			{
				id: 'scheduled_no_people',
				label: 'No people scheduled',
			},
		]

		this.CHOICES_TEAMS = [
			{
				id: 'scheduled_no_teams',
				label: 'No teams scheduled',
			},
		]
	}

	async init(config) {
		this.configUpdated(config)
	}

	async configUpdated(config) {
		this.config = config
		this.filteredScheduleCache.clear()

		this.initActions()
		this.initFeedbacks()
		this.initVariables()
		this.initPresets()

		this.checkVariables()
		this.checkFeedbacks()

		this.updateStatus(InstanceStatus.Connecting)

		this.stopInterval()

		this.lastServiceTypeId = undefined
		this.lastPlanId = undefined
		this.lastPlanItemId = undefined

		this.initPCOLive()

		this.startScheduleInterval()
	}

	async destroy() {
		//close out any connections
		this.stopInterval()
		this.stopScheduleInterval()

		this.lastServiceTypeId = undefined
		this.lastPlanId = undefined
		this.lastPlanItemId = undefined
	}
}

runEntrypoint(PCOLiveInstance, UpgradeScripts)
