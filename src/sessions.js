// Pre-service / post-service trigger timing.
//
// Kept free of Companion / network dependencies so it can be unit tested on its own.
//
// Services from every loaded Service Type are grouped into "sessions": back-to-back services
// whose gap (end of one to start of the next) is no more than `gapMinutes` belong to the same
// session. With services at 8:45, 11:15 and 6:30 PM and a 120 minute gap, 8:45 + 11:15 form
// the morning session and 6:30 PM is its own evening session.
//
// The Pre-Service condition fires before the FIRST service of each session; the Post-Service
// condition fires after the LAST service of each session. Each one is "active" for a short
// window starting at its fire time, so a Companion trigger set to run "when the condition
// becomes true" runs exactly once per session.

const MINUTE = 60 * 1000

function toMs(value) {
	if (!value) return null
	const ms = new Date(value).getTime()
	return Number.isNaN(ms) ? null : ms
}

function normName(name) {
	return String(name || '')
		.trim()
		.toLowerCase()
}

/**
 * Parse PCO plans responses (include=plan_times) into plans with all their times.
 * @param {Array<{serviceTypeId, serviceTypeName, response}>} responses
 */
function parsePlans(responses) {
	const plans = []
	const seen = new Set()

	for (const { serviceTypeId, serviceTypeName, response } of responses) {
		if (!response || !Array.isArray(response.data)) continue

		const timesById = {}
		for (const inc of response.included || []) {
			if (inc.type === 'PlanTime') timesById[inc.id] = inc
		}

		for (const plan of response.data) {
			if (seen.has(String(plan.id))) continue
			seen.add(String(plan.id))

			const times = (plan.relationships?.plan_times?.data || [])
				.map((ref) => timesById[ref.id])
				.filter(Boolean)
				.map((t) => {
					const startsAt = toMs(t.attributes?.starts_at)
					let endsAt = toMs(t.attributes?.ends_at)
					if (startsAt !== null && (endsAt === null || endsAt < startsAt)) endsAt = startsAt + 2 * 60 * MINUTE
					return {
						id: String(t.id),
						name: t.attributes?.name || '',
						timeType: String(t.attributes?.time_type ?? '').toLowerCase(),
						startsAt,
						endsAt,
						liveStartsAt: toMs(t.attributes?.live_starts_at),
						liveEndsAt: toMs(t.attributes?.live_ends_at),
					}
				})
				.filter((t) => t.startsAt !== null)

			plans.push({
				planId: String(plan.id),
				serviceTypeId: String(serviceTypeId),
				serviceTypeName: serviceTypeName || String(serviceTypeId),
				dates: plan.attributes?.dates || plan.attributes?.title || '',
				times,
			})
		}
	}

	return plans
}

/** Distinct names of rehearsal / other times, for the dropdowns. `kind` limits it to 'rehearsal' or 'other'. */
function namedTimeChoices(plans, kind = null) {
	const names = new Map()
	for (const p of plans) {
		for (const t of p.times) {
			if (t.timeType === 'service' || !t.name) continue
			if (kind && t.timeType !== kind) continue
			const key = normName(t.name)
			if (!names.has(key)) names.set(key, t.name.trim())
		}
	}
	return [...names.values()].sort((a, b) => a.localeCompare(b)).map((n) => ({ id: n, label: n }))
}

/**
 * Which plan times make up blocks.
 *   kind:  'service' (default) | 'rehearsal' | 'other'   (PCO's time types)
 *   names: [] = every time of that kind; otherwise only times with these names (ignoring capitals)
 */
function timeSelector(options = {}) {
	const kind = ['rehearsal', 'other'].includes(options.timesKind) ? options.timesKind : 'service'
	const names =
		kind === 'service'
			? []
			: (Array.isArray(options.timeNames) ? options.timeNames : options.timeNames ? [options.timeNames] : [])
					.map(normName)
					.filter((n) => n !== '')
	return { kind, names }
}

/**
 * Group times from all plans into sessions ("blocks"). By default service times; pass a
 * selector (see timeSelector) to group rehearsal or other times instead.
 * Each session's times are in `session.services` (named for the default case).
 */
function buildSessions(plans, gapMinutes, selector = { kind: 'service', names: [] }) {
	const gapMs = (Number(gapMinutes) >= 0 ? Number(gapMinutes) : 120) * MINUTE

	const services = []
	for (const p of plans) {
		for (const t of p.times) {
			if (t.timeType !== selector.kind) continue
			if (selector.names.length > 0 && !selector.names.includes(normName(t.name))) continue
			services.push({ ...t, plan: p })
		}
	}
	services.sort((a, b) => a.startsAt - b.startsAt)

	const sessions = []
	let current = null
	for (const s of services) {
		if (current && s.startsAt - current.plannedEnd <= gapMs) {
			current.services.push(s)
			current.plannedEnd = Math.max(current.plannedEnd, s.endsAt)
		} else {
			current = { services: [s], firstStart: s.startsAt, plannedEnd: s.endsAt }
			sessions.push(current)
		}
	}

	for (const session of sessions) {
		session.kind = selector.kind
		session.plans = [...new Set(session.services.map((s) => s.plan))]
		// The final service is the one that ends last (by plan)
		session.lastService = session.services.reduce((a, b) => (b.endsAt >= a.endsAt ? b : a))
		session.label = session.plans.map((p) => `${p.serviceTypeName} - ${p.dates}`).join(' + ')
	}

	return sessions
}

/**
 * When does the Pre-Service condition fire for this session?
 * options: { anchor: 'service' | 'named', timeName, offsetMinutes, fallbackToService }
 * Returns ms or null (no fire for this session).
 */
function preServiceFireTime(session, plans, options = {}) {
	const offset = (Number(options.offsetMinutes) || 0) * MINUTE
	let anchor = session.firstStart

	if (options.anchor === 'named') {
		const wanted = normName(options.timeName)
		let found = null
		// Look in this session's plans for a matching rehearsal/other time on the same
		// morning/afternoon: from 12 hours before the first service until the session's last
		// service ends (so e.g. a Thursday rehearsal is ignored). Use the earliest one found.
		const windowStart = session.firstStart - 12 * 60 * MINUTE
		for (const p of session.plans) {
			for (const t of p.times) {
				if (t.timeType === 'service' || normName(t.name) !== wanted) continue
				if (t.startsAt < windowStart || t.startsAt > session.plannedEnd) continue
				if (found === null || t.startsAt < found) found = t.startsAt
			}
		}
		if (found !== null) {
			anchor = found
		} else if (options.fallbackToService === false) {
			return null
		}
	}

	return anchor - offset
}

/**
 * When does the Post-Service condition fire for this session?
 * options: { anchor: 'planned' | 'live', offsetMinutes, liveFallbackMinutes }
 *  - planned: planned end of the session's last service + offset
 *  - live: when the last service is ended in LIVE + offset. If it hasn't been ended in LIVE
 *    by `liveFallbackMinutes` after its planned end, fire then anyway (0 = never fall back).
 * Returns ms or null (not known yet / won't fire).
 */
function postServiceFireTime(session, now, options = {}) {
	const offset = (Number(options.offsetMinutes) || 0) * MINUTE

	// LIVE only times services, so rehearsal / other blocks always use the planned end
	if (options.anchor !== 'live' || (session.kind && session.kind !== 'service')) {
		return session.plannedEnd + offset
	}

	const last = session.lastService
	if (last.liveEndsAt !== null) {
		return last.liveEndsAt + offset
	}

	const fallback = Number(options.liveFallbackMinutes) || 0
	if (fallback > 0) {
		return session.plannedEnd + fallback * MINUTE
	}
	return null
}

/**
 * Is `now` inside an active window? Returns the matching session or null.
 *
 * `startedAt` is when the module (re)started. Unless `catchUp` is true, a fire time from
 * before the start is ignored. This way restarting Companion part-way through a window (or
 * mid-service) never runs the trigger a second time; it only fires if the fire time passes
 * while the module is running.
 */
function activeSession(sessions, now, fireTimeFn, activeMinutes, startedAt = null, catchUp = false) {
	const activeMs = Math.max(Number(activeMinutes) || 0, 0.25) * MINUTE
	for (const session of sessions) {
		const fireAt = fireTimeFn(session)
		if (fireAt === null || now < fireAt || now >= fireAt + activeMs) continue
		if (!catchUp && startedAt !== null && fireAt < startedAt) continue
		return session
	}
	return null
}

/** The session that is happening now, or the next one to start. */
function currentOrNextSession(sessions, now) {
	const stillRunning = (s) =>
		s.lastService.liveStartsAt !== null && s.lastService.liveEndsAt === null && now < s.plannedEnd + 2 * 60 * MINUTE
	return sessions.find((s) => now < s.plannedEnd || stillRunning(s)) || null
}

/**
 * When "busy" time starts for a block: `minutesBefore` before the earliest time of any kind
 * (e.g. Tech Call Time, rehearsal) in the block's plans on the same day, or the first service
 * if that is earlier.
 */
function blockBusyStart(session, minutesBefore) {
	let earliest = session.firstStart
	const windowStart = session.firstStart - 12 * 60 * MINUTE
	for (const p of session.plans) {
		for (const t of p.times) {
			if (t.startsAt >= windowStart && t.startsAt < earliest) earliest = t.startsAt
		}
	}
	return earliest - (Number(minutesBefore) || 0) * MINUTE
}

/**
 * Is a block over? True once no service in it is running in LIVE and `graceMinutes` have passed
 * since the later of its planned end and its actual LIVE end. A service left running in LIVE
 * (never ended) counts as over 3 hours after the planned end.
 */
function blockIsOver(session, now, graceMinutes) {
	const running = session.services.some((s) => s.liveStartsAt !== null && s.liveEndsAt === null)
	if (running && now <= session.plannedEnd + 3 * 60 * MINUTE) return false
	const lastLiveEnd = Math.max(0, ...session.services.map((s) => s.liveEndsAt || 0))
	const endRef = Math.max(session.plannedEnd, lastLiveEnd)
	return now > endRef + (Number(graceMinutes) || 0) * MINUTE
}

/** Should the schedule be refreshed every minute (true) or every 15 minutes (false)? */
function wantFrequentRefresh(sessions, now, minutesBefore) {
	return sessions.some((s) => now >= blockBusyStart(s, minutesBefore) && !blockIsOver(s, now, 15))
}

/** Should polling of `planId` stop? (`minutesAfter` 0 = never stop) */
function shouldStopPolling(sessions, planId, now, minutesAfter) {
	if (!(Number(minutesAfter) > 0)) return false
	const session = sessions.find((s) => s.plans.some((p) => p.planId === String(planId)))
	if (!session) return false // plan isn't a service we know about (e.g. no service times); leave it alone
	return blockIsOver(session, now, minutesAfter)
}

module.exports = {
	timeSelector,
	blockBusyStart,
	blockIsOver,
	wantFrequentRefresh,
	shouldStopPolling,
	parsePlans,
	namedTimeChoices,
	buildSessions,
	preServiceFireTime,
	postServiceFireTime,
	activeSession,
	currentOrNextSession,
}
