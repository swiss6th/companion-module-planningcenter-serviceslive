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

**"Any Service Type" actions**

These look at every Service Type this instance has loaded (all of them, or only those in the Parent Folder / Service Type set in the config) and pick the plan to control automatically:

1. If a service is running in LIVE right now (started but not yet advanced past its last item), that plan is used, even if it is running past the next service's start time. If more than one is running, the most recently started one is used.
2. For _Previous_ and _Release Control_ only: if nothing is running, a service that ended in the last hour is used, so you can step back into (or release) a service that just ended. _Reset Live Times_ never picks a service that has already ended, so its recorded times are safe.
3. Otherwise, the plan with the next service time that hasn't started yet is used.

Only **service** times count; rehearsal and other times are ignored. Always press _Next_ after the last item so the service is marked as ended in LIVE (this also records the last item's length). A service that is never ended is ignored once it is more than 60 minutes past its scheduled end (adjustable per action).

### Pre-Service / Post-Service Triggers

Two feedbacks can be used as **Trigger conditions** (Triggers → event _"On condition becoming true"_) to run a set of actions before and after your services:

- **Pre-Service Time Reached (first service of a block)**: true for a few minutes starting at a set time before the first service of each block. Measure from the start of the first service, or from a named Rehearsal / Other time in the plan (e.g. 15 minutes before "Tech Call Time").
- **Post-Service Time Reached (last service of a block)**: true for a few minutes starting at a set time after the last service of each block. Measure from the planned end, or from when the service was actually ended in LIVE. When using LIVE, you can set a fallback so it still fires if nobody ends the service in LIVE.

A **block** is a group of services (from every Service Type this instance loads) with no more than the _Max gap between services_ (instance config, default 120 minutes) between one service's planned end and the next one's planned start. For example, services at 8:45 AM and 11:15 AM form one block and a 6:30 PM service forms another. That gives one pre-service trigger before 8:45, one post-service trigger after 11:15, then another pair around 6:30.

The schedule is re-read from PCO every minute (or use the _Refresh Service Schedule_ action), and the conditions are checked every 10 seconds. These work even when polling is turned off.

**Restart safety:** a condition only becomes true if its fire time passes while Companion (this connection) is running. Restarting Companion during a service, or inside the "Stay true for" window, will not run the trigger again. The catch: if Companion is off at the exact fire time, that trigger is skipped. To run it late instead, turn on _Catch up if Companion was off at the fire time_: if Companion starts within the "Stay true for" window, the trigger runs then. With catch-up on, a restart inside the window can run the trigger twice, so keep the window short. Changing this connection's config counts as a restart.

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
