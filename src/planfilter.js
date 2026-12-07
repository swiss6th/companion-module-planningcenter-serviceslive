// Which plans count for the "Any Service Type" actions and the Pre/Post-Service conditions.
//
// Kept free of Companion / network dependencies so it can be unit tested on its own.
//
// A filter is:
//   {
//     serviceTypes: null | [ids]          null = every loaded service type
//     note: null | { category, match, value, missing }
//   }
//     match:   'is' | 'is_not' | 'contains' | 'not_contains'  (ignores capitals / extra spaces)
//     missing: 'include' | 'exclude'   what to do with a plan that has no note in the category
//
// The connection config holds the default filter; each action / feedback can use it or
// choose its own.

const NOTE_MATCH_CHOICES = [
	{ id: 'is', label: 'is' },
	{ id: 'is_not', label: 'is not' },
	{ id: 'contains', label: 'contains' },
	{ id: 'not_contains', label: 'does not contain' },
]

const NOTE_MISSING_CHOICES = [
	{ id: 'include', label: 'Include the plan' },
	{ id: 'exclude', label: 'Leave the plan out' },
]

function norm(s) {
	return String(s ?? '')
		.replace(/<[^>]*>/g, ' ') // in case a note contains HTML
		.replace(/&nbsp;/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.toLowerCase()
}

function toIdList(value) {
	if (Array.isArray(value)) return value.map(String).filter((v) => v !== '')
	if (value === undefined || value === null || value === '') return []
	return [String(value)]
}

/** Build a filter from settings that use the given key names. */
function filterFromSettings(s, keys) {
	const filter = { serviceTypes: null, note: null }

	if (s[keys.stMode] === 'selected') {
		filter.serviceTypes = toIdList(s[keys.serviceTypes])
	}

	if (s[keys.noteEnabled] && String(s[keys.noteCategory] ?? '').trim() !== '' && norm(s[keys.noteValue]) !== '') {
		filter.note = {
			category: String(s[keys.noteCategory]).trim(),
			match: NOTE_MATCH_CHOICES.some((c) => c.id === s[keys.noteMatch]) ? s[keys.noteMatch] : 'is_not',
			value: String(s[keys.noteValue]),
			missing: s[keys.noteMissing] === 'exclude' ? 'exclude' : 'include',
		}
	}

	return filter
}

const CONFIG_KEYS = {
	stMode: 'filterStMode',
	serviceTypes: 'filterServiceTypes',
	noteEnabled: 'filterNoteEnabled',
	noteCategory: 'filterNoteCategory',
	noteMatch: 'filterNoteMatch',
	noteValue: 'filterNoteValue',
	noteMissing: 'filterNoteMissing',
}

const OPTION_KEYS = {
	stMode: 'stMode',
	serviceTypes: 'serviceTypes',
	noteEnabled: 'noteFilter',
	noteCategory: 'noteCategory',
	noteMatch: 'noteMatch',
	noteValue: 'noteValue',
	noteMissing: 'noteMissing',
}

/**
 * The filter an action / feedback should use.
 * Options saved before filters existed have no filterSource, so they use the connection default.
 */
function resolveFilter(config, options) {
	if (options && options.filterSource === 'custom') {
		return filterFromSettings(options, OPTION_KEYS)
	}
	return filterFromSettings(config || {}, CONFIG_KEYS)
}

/**
 * Does a plan's notes pass the note filter?
 * @param notes array of { category, content }
 */
function notesPass(notes, noteFilter) {
	const wantedCategory = norm(noteFilter.category)
	const values = notes.filter((n) => norm(n.category) === wantedCategory && norm(n.content) !== '').map((n) => norm(n.content))

	if (values.length === 0) {
		return noteFilter.missing !== 'exclude'
	}

	const v = norm(noteFilter.value)
	switch (noteFilter.match) {
		case 'is':
			return values.some((x) => x === v)
		case 'is_not':
			return !values.some((x) => x === v)
		case 'contains':
			return values.some((x) => x.includes(v))
		case 'not_contains':
			return !values.some((x) => x.includes(v))
		default:
			return true
	}
}

/**
 * Check one plan against a filter.
 * @param plan { planId, serviceTypeId }
 * @param notesCache Map planId -> { notes, fetchedAt }
 * @returns 'yes' | 'no' | 'unknown' (notes needed but not loaded yet)
 */
function planPasses(plan, filter, notesCache) {
	if (filter.serviceTypes !== null && !filter.serviceTypes.includes(String(plan.serviceTypeId))) {
		return 'no'
	}
	if (filter.note) {
		const cached = notesCache && notesCache.get(String(plan.planId))
		if (!cached) return 'unknown'
		return notesPass(cached.notes, filter.note) ? 'yes' : 'no'
	}
	return 'yes'
}

/**
 * Apply a filter to plans-list responses (the shape fetched from PCO).
 * @param unknownAs 'include' | 'exclude' how to treat plans whose notes aren't loaded yet
 * @returns { responses, unknownPlanIds }
 */
function filterResponses(responses, filter, notesCache, unknownAs = 'include') {
	const unknownPlanIds = []

	const filtered = responses.map((r) => {
		if (!r.response || !Array.isArray(r.response.data)) return r
		const data = r.response.data.filter((plan) => {
			const result = planPasses({ planId: plan.id, serviceTypeId: r.serviceTypeId }, filter, notesCache)
			if (result === 'unknown') {
				unknownPlanIds.push(String(plan.id))
				return unknownAs === 'include'
			}
			return result === 'yes'
		})
		return { ...r, response: { ...r.response, data } }
	})

	return { responses: filtered, unknownPlanIds }
}

/** A short text describing a filter, for logs. */
function describeFilter(filter, serviceTypeNames = {}) {
	const parts = []
	if (filter.serviceTypes === null) {
		parts.push('all Service Types')
	} else {
		parts.push(filter.serviceTypes.map((id) => serviceTypeNames[id] || id).join(', ') || 'no Service Types')
	}
	if (filter.note) {
		const m = NOTE_MATCH_CHOICES.find((c) => c.id === filter.note.match)
		parts.push(`note "${filter.note.category}" ${m ? m.label : filter.note.match} "${filter.note.value}"`)
	}
	return parts.join('; ')
}

/** Options added to every "Any Service Type" action and the Pre/Post-Service feedbacks. */
function filterOptionFields(serviceTypeChoices, noteCategoryChoices) {
	const custom = (o) => o.filterSource === 'custom'
	const customNote = (o) => o.filterSource === 'custom' && !!o.noteFilter
	return [
		{
			type: 'dropdown',
			label: 'Plans to consider',
			id: 'filterSource',
			default: 'default',
			choices: [
				{ id: 'default', label: "Use the connection's plan filter" },
				{ id: 'custom', label: 'Choose for this one' },
			],
		},
		{
			type: 'dropdown',
			label: 'Service Types',
			id: 'stMode',
			default: 'all',
			choices: [
				{ id: 'all', label: 'Any Service Type' },
				{ id: 'selected', label: 'Selected Service Types' },
			],
			isVisible: custom,
		},
		{
			type: 'multidropdown',
			label: 'Selected Service Types',
			id: 'serviceTypes',
			default: [],
			choices: serviceTypeChoices,
			isVisible: (o) => o.filterSource === 'custom' && o.stMode === 'selected',
		},
		{
			type: 'checkbox',
			label: 'Also filter by a plan note',
			id: 'noteFilter',
			default: false,
			isVisible: custom,
		},
		{
			type: 'dropdown',
			label: 'Plan note category',
			id: 'noteCategory',
			default: noteCategoryChoices[0] ? noteCategoryChoices[0].id : '',
			choices: noteCategoryChoices,
			allowCustom: true,
			isVisible: customNote,
		},
		{
			type: 'dropdown',
			label: 'Note',
			id: 'noteMatch',
			default: 'is_not',
			choices: NOTE_MATCH_CHOICES,
			isVisible: customNote,
		},
		{
			type: 'textinput',
			label: 'Value',
			id: 'noteValue',
			default: '',
			tooltip: 'Compared without regard to capitals or extra spaces, e.g. "Off-Site".',
			isVisible: customNote,
		},
		{
			type: 'dropdown',
			label: 'If the plan has no note in this category',
			id: 'noteMissing',
			default: 'include',
			choices: NOTE_MISSING_CHOICES,
			isVisible: customNote,
		},
	]
}

/** The connection-config version of the same fields (the default filter). */
function filterConfigFields(serviceTypeChoices, noteCategoryChoices) {
	return [
		{
			type: 'static-text',
			id: 'info_filter',
			width: 12,
			label: 'Plan Filter',
			value:
				'Which plans the "Any Service Type" actions and the Pre/Post-Service conditions use, unless an action or condition chooses its own. Tip: mark the exception, e.g. Service Location "is not" Off-Site, so a plan without the note still counts.',
		},
		{
			type: 'dropdown',
			id: 'filterStMode',
			label: 'Service Types',
			width: 4,
			default: 'all',
			choices: [
				{ id: 'all', label: 'Any Service Type' },
				{ id: 'selected', label: 'Selected Service Types' },
			],
		},
		{
			type: 'multidropdown',
			id: 'filterServiceTypes',
			label: 'Selected Service Types',
			width: 8,
			default: [],
			choices: serviceTypeChoices,
			isVisible: (c) => c.filterStMode === 'selected',
		},
		{
			type: 'checkbox',
			id: 'filterNoteEnabled',
			label: 'Also filter by a plan note',
			width: 4,
			default: false,
		},
		{
			type: 'dropdown',
			id: 'filterNoteCategory',
			label: 'Plan note category',
			width: 4,
			default: noteCategoryChoices[0] ? noteCategoryChoices[0].id : '',
			choices: noteCategoryChoices,
			allowCustom: true,
			isVisible: (c) => !!c.filterNoteEnabled,
		},
		{
			type: 'dropdown',
			id: 'filterNoteMatch',
			label: 'Note',
			width: 4,
			default: 'is_not',
			choices: NOTE_MATCH_CHOICES,
			isVisible: (c) => !!c.filterNoteEnabled,
		},
		{
			type: 'textinput',
			id: 'filterNoteValue',
			label: 'Value',
			width: 6,
			default: '',
			isVisible: (c) => !!c.filterNoteEnabled,
		},
		{
			type: 'dropdown',
			id: 'filterNoteMissing',
			label: 'If the plan has no note in this category',
			width: 6,
			default: 'include',
			choices: NOTE_MISSING_CHOICES,
			isVisible: (c) => !!c.filterNoteEnabled,
		},
	]
}

module.exports = {
	filterOptionFields,
	filterConfigFields,
	NOTE_MATCH_CHOICES,
	NOTE_MISSING_CHOICES,
	resolveFilter,
	notesPass,
	planPasses,
	filterResponses,
	describeFilter,
}
