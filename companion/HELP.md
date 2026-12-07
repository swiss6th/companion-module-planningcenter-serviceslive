## PlanningCenter Online - Services LIVE

This module will allow you to control PCO LIVE and advance your Planning Center Online Service Plans.

### Configuration

- You will need to set up a Personal Access Token in your PCO account.
- <https://api.planningcenteronline.com/oauth/applications>
- The PCO account that makes the token will be the account that controls the plans.
- Supply the Application ID and Secret Key to Companion in the module instance settings.
- You can supply a folder ID to filter the list of services to that specific folder. You can get the folder ID from the URL when viewing that folder in the browser.
- You can also supply a Service Type ID to only return plans for that service type. You can get the Service Type Id from the URL also.
- You can choose how many plans per service type to return and allow as options for control.

### To use the module

Add an action to a button and choose the PCO Plan you wish to control.

**Available actions:**

- Go to Next Item (Select Plan Date from list)
- Go to Previous Item (Select Plan Date from list)
- Reset Live Times (Select Plan from list)
- Go to Next Item of Next Plan in Selected Service Type
- Go to Previous Item of Next Plan in Selected Service Type
- Reset Live Times of Next Plan in Selected Service Type
- Go to Next Item of a Specific Plan (Specify Service Type Id and Plan Id - supports variables)
- Go to Previous Item of a Specific Plan (Specify Service Type Id and Plan Id - supports variables)
- Reset Live Times of a Specific Plan (Specify Service Type Id and Plan Id - supports variables)
- Take Control of Plan (Select Plan Date from list)
- Release Control (Select Plan Date from list)
- Take Control of a Specific Plan (Specify Service Type Id and Plan Id - supports variables)
- Release Control of a Specific Plan (Specify Service Type Id and Plan Id - supports variables)
- Take Control of Next Plan in Selected Service Type
- Release Control of Next Plan in Selected Service Type
- Set Plan Id to poll for variables
- Go to Next Item of Next Plan (Any Service Type)
- Go to Previous Item of Next Plan (Any Service Type)
- Reset Live Times of Next Plan (Any Service Type)
- Take Control of Next Plan (Any Service Type)
- Release Control of Next Plan (Any Service Type)
- Set Plan for Polling to Next Plan (Any Service Type)
- Refresh Service Schedule (Pre/Post-Service Triggers)

**"Any Service Type" actions**

These look at the plans that pass the **plan filter** (see below) in the Service Types this instance has loaded (all of them, or only those in the Parent Folder / Service Type set in the config) and pick the plan to control automatically:

1. The plan this connection last advanced is used again while LIVE is still on one of its items (checked with one request per press). Otherwise, if a service is running in LIVE right now (started but not yet advanced past its last item), that plan is used, even if it is running past the next service's start time. If more than one is running, the most recently started one is used.
2. For _Previous_ and _Release Control_ only: if nothing is running, a service that ended in the last hour is used, so you can step back into (or release) a service that just ended. _Reset Live Times_ never picks a service that has already ended, so its recorded times are safe.
3. Otherwise, the plan with the next service time that hasn't started yet is used.

Only **service** times count; rehearsal and other times are ignored. Always press _Next_ after the last item so the service is marked as ended in LIVE (this also records the last item's length). A service that is never ended is ignored once it is more than 60 minutes past its scheduled end (adjustable per action).

**How "running" and "ended" are decided:** a service has started once LIVE records a start time, and has **ended only once PCO marks its times as recorded** (LIVE has gone past the last item). PCO's LIVE "end" time moves forward with every press, so on its own it does not mean the service is over.

**Test runs:** LIVE times recorded more than 12 hours before a service's planned start (e.g. testing on Thursday with Sunday's plan) are ignored, so they never make the module skip that service. If a test run left LIVE at the end of the service, _Next_ can't restart it: the log will say so. Press _Reset Live Times of Next Plan (Any Service Type)_ once, or turn on **Automatically clear leftover test runs** in the connection settings (off by default, because it deletes LIVE times). After testing, it's still best to reset the plans you tested with.

### Plan Filter

The connection config has a default **plan filter**, used by the "Any Service Type" actions, the Pre/Post-Service conditions and the Service Block variables. Each of those actions and conditions can use it (_Plans to consider: Use the connection's plan filter_, the default) or choose its own.

- **Service Types:** _Any Service Type_, or _Selected Service Types_ (pick one or more).
- **Plan note (optional):** a plan note category (e.g. "Service Location"), _is / is not / contains / does not contain_ a value (ignoring capitals and extra spaces), and what to do when a plan has no note in that category.

Tip: mark the exception rather than every normal plan. For example, _Service Location **is not** "Off-Site"_ with _Include the plan_ when the note is missing. A plan without the note still counts, so forgetting to add the note on a normal Sunday never stops your triggers. A dedicated Service Type for off-campus events (left out of _Selected Service Types_) works too.

Plans that are left out are removed before services are grouped into blocks, so they can't start, join or extend a block.

#### Rehearsals and other times

By default the conditions work on **service** times. Set _Times to use_ to **Rehearsals** or **Other times** to run actions around those instead, for example a Tuesday-night rehearsal that belongs to Sunday's plan. Optionally pick _Only these names_ (e.g. "Band Rehearsal" and "Choir Rehearsal"); leave it empty to use every rehearsal (or other time).

- Times from every plan and Service Type that pass the plan filter are grouped into blocks with the same gap rule, so a Band Rehearsal at 7:30 PM (Contemporary) and a Choir Rehearsal at 8:40 PM (Traditional) on the same night form one block: one pre-rehearsal trigger before 7:30 and one post-rehearsal trigger after the Choir Rehearsal ends.
- _Use a different max gap between times in a block_ overrides the connection's gap setting for that condition.
- LIVE only times services, so the post condition always measures from the **planned end** of rehearsals and other times.
- Use a separate pair of conditions (and triggers) for rehearsals; your service conditions are unaffected.


Two feedbacks (_Pre-Service / Pre-Rehearsal Time Reached_ and _Post-Service / Post-Rehearsal Time Reached_) can be used as **Trigger conditions** (Triggers → event _"On condition becoming true"_) to run a set of actions before and after your services:

- **Pre-Service Time Reached (first service of a block)**: true for a few minutes starting at a set time before the first service of each block. Measure from the start of the first service, or from a named Rehearsal / Other time in the plan (e.g. 15 minutes before "Tech Call Time").
- **Post-Service Time Reached (last service of a block)**: true for a few minutes starting at a set time after the last service of each block. Measure from the planned end, or from when the service was actually ended in LIVE. When using LIVE, you can set a fallback so it still fires if nobody ends the service in LIVE.

A **block** is a group of services (that pass the plan filter) with no more than the _Max gap between services_ (instance config, default 120 minutes) between one service's planned end and the next one's planned start. For example, services at 8:45 AM and 11:15 AM form one block and a 6:30 PM service forms another. That gives one pre-service trigger before 8:45, one post-service trigger after 11:15, then another pair around 6:30.

The conditions are checked every 10 seconds and work even when polling is turned off. See _API Usage_ below for how often plans are re-read.

**Restart safety:** a condition only becomes true if its fire time passes while Companion (this connection) is running. Restarting Companion during a service, or inside the "Stay true for" window, will not run the trigger again. The catch: if Companion is off at the exact fire time, that trigger is skipped. To run it late instead, turn on _Catch up if Companion was off at the fire time_: if Companion starts within the "Stay true for" window, the trigger runs then. With catch-up on, a restart inside the window can run the trigger twice, so keep the window short. Changing this connection's config does not count as a restart.

### API Usage

Planning Center allows 100 requests per 20 seconds **per user**, shared with any other scripts that sign in as the same user. To stay well under it, this connection:

- Re-reads the plans **every minute** only from _Check the schedule every minute starting this many minutes before a block_ (config, default 120) before the earliest time in a block's plans that day (e.g. Tech Call Time) until the block is over. Otherwise **every 15 minutes**.
- Re-reads plan notes (only when a note filter is in use, only for plans in the next 2 days) every 15 minutes around services, hourly otherwise.
- **Stops polling** _Stop polling this many minutes after the controlled plan's block ends_ (config, default 30; 0 = never). Polling starts again the next time a plan is controlled or set for polling.
- While polling, reads item note categories and team positions at most once a minute (the LIVE status is still read at the polling rate).
- Caches people's photos by their web address, so a photo is downloaded and converted once, not on every poll. A changed photo in PCO has a new address and shows up right away; cached photos are re-downloaded every 12 hours.
- On a button press, re-reads only the times of the plan it's about to use, and skips the take-control check when this connection already controls that plan. A typical press is 2 requests.
- Watches PCO's rate-limit headers: when the shared limit is 70% used, polling and schedule refreshes pause until it drops. Button presses always go through. If PCO answers "too many requests", it waits the time PCO asks for (up to 30 seconds) and tries once more.

In testing, a typical Sunday used about 9 requests per 20 seconds while polling at 3 seconds during services, about 4 a minute in the 2 hours before services, and under 1 a minute the rest of the day.

**Available Variables:**

- Organization Name

- Plan Title
- Plan Series
- Plan Index (Current Item Location in overall Plan)
- Plan Length (Total Items in Plan)

- Plan Current Item
- Plan Current Item Time Length
- Plan Current Item Time Started
- Plan Current Item Time Remaining
- Plan Current Item Time Should Finish
- Plan Current Item Key

- Plan Next Item
- Plan Next Item Time Length
- Plan Next Item Key

- Last Controlled Service Type ID
- Last Controlled Service Type Name
- Last Controlled Plan ID
- Last Controlled Plan Name

- Service Block (current or next): Plans, Date, First Service Start, Last Service Planned End, Number of Services
