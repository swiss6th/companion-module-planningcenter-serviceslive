// Logic for picking "the next plan" across every loaded Service Type.
//
// Kept free of Companion / network dependencies so it can be unit tested on its own.
//
// Rules, in order:
//   1. A plan whose service is running in LIVE right now (a service time has been started
//      but not ended) wins. This is what keeps an earlier service that runs late in control
//      even after the next service's scheduled start time has passed. If more than one plan
//      is running, the one started most recently wins.
//      A running plan is ignored once it is more than `abandonMinutes` past its scheduled end,
//      so a service someone forgot to advance to the end doesn't block the next one forever.
//   2. (Previous only) If nothing is running, the plan whose service ended most recently
//      (within `recentEndMinutes`) wins, so "Previous" can step back into a service that was
//      ended by accident.
//   3. Otherwise, the plan with the earliest service time that has not been started yet and
//      whose scheduled end hasn't passed wins (i.e. the next service to start).

const DEFAULT_ABANDON_MINUTES = 60
const DEFAULT_RECENT_END_MINUTES = 60

function toMs(value) {
	if (!value) return null
	const ms = new Date(value).getTime()
	return Number.isNaN(ms) ? null : ms
}

/**
 * Turn raw PCO API responses (plans list with include=plan_times) into candidate objects.
 * @param {Array<{serviceTypeId: string, serviceTypeName: string, response: object}>} responses
 */
function buildCandidates(responses) {
	const candidates = []
	let anyServiceTimes = false

	for (const { serviceTypeId, serviceTypeName, response } of responses) {
		if (!response || !Array.isArray(response.data)) continue

		const timesById = {}
		for (const inc of response.included || []) {
			if (inc.type === 'PlanTime') timesById[inc.id] = inc
		}

		for (const plan of response.data) {
			const timeRefs = plan.relationships?.plan_times?.data || []
			const allTimes = timeRefs
				.map((ref) => timesById[ref.id])
				.filter(Boolean)
				.map((t) => ({
					id: t.id,
					timeType: String(t.attributes?.time_type ?? '').toLowerCase(),
					startsAt: toMs(t.attributes?.starts_at),
					endsAt: toMs(t.attributes?.ends_at),
					liveStartsAt: toMs(t.attributes?.live_starts_at),
					liveEndsAt: toMs(t.attributes?.live_ends_at),
				}))
				.filter((t) => t.startsAt !== null)

			const serviceTimes = allTimes.filter((t) => t.timeType === 'service')
			if (serviceTimes.length > 0) anyServiceTimes = true

			candidates.push({
				planId: String(plan.id),
				serviceTypeId: String(serviceTypeId),
				label: `${serviceTypeName || serviceTypeId} - ${plan.attributes?.dates || plan.attributes?.title || ''} (${plan.id})`,
				serviceTimes,
				allTimes,
			})
		}
	}

	// If PCO ever reports time_type in a form we don't recognise, fall back to every time
	// rather than finding nothing at all.
	for (const c of candidates) {
		c.times = anyServiceTimes ? c.serviceTimes : c.allTimes
		// A time with no end gets treated as a 2 hour slot.
		for (const t of c.times) {
			if (t.endsAt === null || t.endsAt < t.startsAt) t.endsAt = t.startsAt + 2 * 60 * 60 * 1000
		}
		delete c.serviceTimes
		delete c.allTimes
	}

	return candidates.filter((c) => c.times.length > 0)
}

/**
 * @param {Array} candidates output of buildCandidates
 * @param {'next'|'previous'} direction
 * @param {number} now ms since epoch
 * @returns {{planId, serviceTypeId, label, reason} | null}
 */
function selectPlan(candidates, direction, now, options = {}) {
	const abandonMs = (options.abandonMinutes ?? DEFAULT_ABANDON_MINUTES) * 60 * 1000
	const recentEndMs = (options.recentEndMinutes ?? DEFAULT_RECENT_END_MINUTES) * 60 * 1000

	// Deduplicate by plan id (same plan could only appear once, but be safe)
	const seen = new Set()
	candidates = candidates.filter((c) => (seen.has(c.planId) ? false : seen.add(c.planId)))

	const pick = (c, reason) => ({ planId: c.planId, serviceTypeId: c.serviceTypeId, label: c.label, reason })

	// 1. Running now
	const running = []
	for (const c of candidates) {
		const runningTimes = c.times.filter((t) => t.liveStartsAt !== null && t.liveEndsAt === null)
		if (runningTimes.length === 0) continue
		const scheduledEnd = Math.max(...c.times.map((t) => t.endsAt))
		if (now > scheduledEnd + abandonMs) continue
		running.push({ c, startedAt: Math.max(...runningTimes.map((t) => t.liveStartsAt)) })
	}
	if (running.length > 0) {
		running.sort((a, b) => b.startedAt - a.startedAt)
		return pick(running[0].c, 'in progress')
	}

	// 2. Previous: step back into a service that just ended
	if (direction === 'previous') {
		let best = null
		for (const c of candidates) {
			for (const t of c.times) {
				if (t.liveEndsAt !== null && t.liveEndsAt <= now && now - t.liveEndsAt <= recentEndMs) {
					if (!best || t.liveEndsAt > best.endedAt) best = { c, endedAt: t.liveEndsAt }
				}
			}
		}
		if (best) return pick(best.c, 'ended recently')
	}

	// 3. Next service to start
	let best = null
	for (const c of candidates) {
		for (const t of c.times) {
			if (t.liveStartsAt !== null) continue // already started (and ended, or we'd have matched above)
			if (t.endsAt < now) continue // its slot has already passed without being started
			if (!best || t.startsAt < best.startsAt) best = { c, startsAt: t.startsAt }
		}
	}
	if (best) return pick(best.c, 'next scheduled')

	return null
}

module.exports = { buildCandidates, selectPlan, DEFAULT_ABANDON_MINUTES, DEFAULT_RECENT_END_MINUTES }
