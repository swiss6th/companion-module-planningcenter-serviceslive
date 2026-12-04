// Cached plans (with their times) from every loaded Service Type, plus the rate-limit guard.
//
// Kept free of Companion / network dependencies so it can be unit tested on its own.
//
// The cache is refreshed in full on a schedule (every minute close to services, every 15
// minutes otherwise). Button presses re-read only the times of the one or two plans that matter.

const MINUTE = 60 * 1000

class PlanStore {
	constructor() {
		this.plans = new Map() // planId -> { planId, serviceTypeId, serviceTypeName, plan (raw), times (raw PlanTime[]) }
		this.refreshedAt = null
		this.version = 0
	}

	/** Replace the cache from full plans-list responses. A service type whose request failed keeps its old plans. */
	replaceFromResponses(responses, now) {
		const failedTypes = new Set(responses.filter((r) => !r.response || !Array.isArray(r.response.data)).map((r) => String(r.serviceTypeId)))
		const next = new Map()

		for (const [id, p] of this.plans) {
			if (failedTypes.has(p.serviceTypeId)) next.set(id, p)
		}

		for (const { serviceTypeId, serviceTypeName, response } of responses) {
			if (!response || !Array.isArray(response.data)) continue
			const timesById = {}
			for (const inc of response.included || []) {
				if (inc.type === 'PlanTime') timesById[inc.id] = inc
			}
			for (const plan of response.data) {
				const times = (plan.relationships?.plan_times?.data || []).map((ref) => timesById[ref.id]).filter(Boolean)
				next.set(String(plan.id), {
					planId: String(plan.id),
					serviceTypeId: String(serviceTypeId),
					serviceTypeName: serviceTypeName || String(serviceTypeId),
					plan,
					times,
				})
			}
		}

		this.plans = next
		this.refreshedAt = now
		this.version++
	}

	/** Replace one plan's times from a /plans/{id}/plan_times response. */
	updatePlanTimes(planId, response) {
		const p = this.plans.get(String(planId))
		if (!p || !response || !Array.isArray(response.data)) return false
		p.times = response.data.filter((t) => t.type === 'PlanTime')
		this.version++
		return true
	}

	get(planId) {
		return this.plans.get(String(planId))
	}

	/** Rebuild plans-list responses (the shape nextplan.js / sessions.js read), grouped by service type. */
	toResponses() {
		const byType = new Map()
		for (const p of this.plans.values()) {
			if (!byType.has(p.serviceTypeId)) {
				byType.set(p.serviceTypeId, {
					serviceTypeId: p.serviceTypeId,
					serviceTypeName: p.serviceTypeName,
					response: { data: [], included: [] },
				})
			}
			const r = byType.get(p.serviceTypeId).response
			r.data.push({
				...p.plan,
				relationships: { ...(p.plan.relationships || {}), plan_times: { data: p.times.map((t) => ({ type: 'PlanTime', id: t.id })) } },
			})
			r.included.push(...p.times)
		}
		return [...byType.values()]
	}

	/** Plans with any time between `from` and `to` (ms). */
	planIdsWithTimesBetween(from, to) {
		const ids = []
		for (const p of this.plans.values()) {
			if (
				p.times.some((t) => {
					const s = new Date(t.attributes?.starts_at).getTime()
					return s >= from && s <= to
				})
			) {
				ids.push(p.planId)
			}
		}
		return ids
	}
}

/**
 * Tracks Planning Center's rate-limit headers.
 * PCO allows 100 requests per 20 seconds per user, shared by every script using that user.
 */
class RateGuard {
	constructor(busyFraction = 0.7) {
		this.busyFraction = busyFraction
		this.count = null
		this.limit = null
		this.periodMs = 20 * 1000
		this.seenAt = null
		this.blockedUntil = 0
	}

	/** Call with every response's headers (lower-case keys) and status code. */
	update(headers, statusCode, now) {
		if (headers) {
			const count = parseInt(headers['x-pco-api-request-rate-count'], 10)
			const limit = parseInt(headers['x-pco-api-request-rate-limit'], 10)
			const period = parseInt(headers['x-pco-api-request-rate-period'], 10)
			if (!Number.isNaN(count)) {
				this.count = count
				this.seenAt = now
			}
			if (!Number.isNaN(limit) && limit > 0) this.limit = limit
			if (!Number.isNaN(period) && period > 0) this.periodMs = period * 1000
		}
		if (statusCode === 429) {
			const retryAfter = parseInt(headers && headers['retry-after'], 10)
			const waitMs = (Number.isNaN(retryAfter) ? this.periodMs / 1000 : retryAfter) * 1000
			this.blockedUntil = Math.max(this.blockedUntil, now + waitMs)
		}
	}

	/** ms to wait before any request may be sent (after a 429). */
	waitMs(now) {
		return Math.max(0, this.blockedUntil - now)
	}

	/** True when non-essential requests (polling, schedule refresh) should be skipped for now. */
	isBusy(now) {
		if (this.waitMs(now) > 0) return true
		if (this.count === null || this.limit === null || this.seenAt === null) return false
		if (now - this.seenAt > this.periodMs) return false // that window is over
		return this.count >= this.limit * this.busyFraction
	}
}

module.exports = { PlanStore, RateGuard, MINUTE }
