# n8n-nodes-zigpoll

This is an n8n community node. It lets you use Zigpoll in your n8n workflows.

Zigpoll is a contextual survey platform that lets you understand what customers think & feel about your product by running highly targeted surveys inside and outside of your product at key moments.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/reference/license/) workflow automation platform.

[Installation](#installation)  
[Operations](#operations)  
[Credentials](#credentials)  
[Compatibility](#compatibility)  
[Usage](#usage)  
[Resources](#resources)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation.

## Operations

The package has three nodes.

**Zigpoll Trigger** starts a workflow the moment a respondent submits answers to the survey you choose. Turn on **Completed Surveys Only** to trigger once per respondent, with all of their answers.

**Zigpoll Polling Trigger** starts a workflow when:

- a respondent gives their email address in a survey (New Email Captured)
- Zigpoll finds a new pattern in your responses, with a headline, what it means and a recommended action (New Pattern)
- a survey is created in your account (New Survey)

**Zigpoll** reads and acts on your survey data. It can also be used as a tool by an n8n AI Agent.

| Resource | Operation | What it does |
| --- | --- | --- |
| Answer | Get Many | The answers given to a survey in a date range, one item per question answered |
| Survey Result | Get Many | One item per question, with how many times each answer was chosen and its share |
| NPS Score | Get | The NPS score for a date range, with promoter, passive and detractor counts |
| Attribution Report | Get | The channel breakdown of a "How did you hear about us?" question, with revenue and change against the previous period |
| Response Count | Get | How many answers a survey received per day, week or month |
| Respondent | Find | A respondent by email, order number, Shopify customer or name, with everything they answered |
| Pattern | Get Many | The patterns Zigpoll found in your responses |
| Captured Email | Get Many | The email addresses respondents gave in a survey |
| Survey | Get Many | Your surveys, filtered by title or status |
| Survey | Publish or Pause | Make a survey live, or pause it |
| Survey Link | Create | A unique, trackable link to a survey, with optional metadata and expiry |
| Invitation | Send Email | Email a survey invitation to one or more recipients |
| Invitation | Send SMS | Text a survey invitation to one or more phone numbers |

## Credentials

You only need a Zigpoll API key. API access requires the Zigpoll Premium plan or higher. Please check out the [Zigpoll Docs](https://docs.zigpoll.com/integrations/n8n) for more information.

## Compatibility

This package was developed & tested with n8n > 1.4.0.

## Usage

### Example 1: post every completed survey to Slack

1. Add a **Zigpoll Trigger** node and choose your Zigpoll credential.
2. Pick a survey in **Survey**, and turn on **Completed Surveys Only** so the workflow runs once per respondent.
3. Add a **Slack** node after it and build the message from the trigger's output, for example:

   ```
   New response to {{ $json.pollTitle }} from {{ $json.email }}
   Heard about us from: {{ $json['how-did-you-hear-about-us'] }}
   ```

4. Activate the workflow. Zigpoll now sends each completed survey to n8n as it happens.

Each item the trigger emits is flat: one field per question (named by the question's handle), one per metadata value (`metadata-<key>`), then the fields about the response itself.

```json
{
  "how-did-you-hear-about-us": "Instagram",
  "how-likely-are-you-to-recommend-us": "9",
  "metadata-order_id": "1042",
  "email": "customer@example.com",
  "participantId": "65a0e1d4c2b3a4000f9d8e77",
  "submissionsComplete": true,
  "pollTitle": "Post-purchase survey",
  "pollId": "64f1c0a2b7e4d9001c3a5f10",
  "timestamp": 1796300000000,
  "receivedAt": 1796300000450
}
```

Run the trigger once with **Listen for test event** to see the exact field names for your own questions. On a survey set to anonymous, `email`, `phone` and `participantId` are left out.

### Example 2: a weekly NPS report by email

1. Add a **Schedule Trigger** node set to run every Monday.
2. Add a **Zigpoll** node with **Resource** `NPS Score` and **Operation** `Get`.
3. Pick the survey, set **Start Date** to `{{ $now.minus({ days: 7 }) }}` and **End Date** to `{{ $now }}`.
4. Add an email node and use `{{ $json.npsScore }}` with the promoter, passive and detractor counts in the body.

### Example 3: look up a customer from a support ticket

1. Start from your helpdesk's trigger node.
2. Add a **Zigpoll** node with **Resource** `Respondent` and **Operation** `Find`, **Search By** `Email`, and the ticket's email address as the value.
3. The node returns the respondent with everything they answered, ready to add to the ticket as a note.

### Using Zigpoll with an AI Agent

The **Zigpoll** node can be attached to an **AI Agent** node as a tool, so the agent can answer questions such as "what was our NPS last month?" from your survey data. For the **Invitation** operations, set the recipients yourself rather than leaving them for the model to fill in.

Dates entered without a time zone are read in the workflow's time zone.

More detail is in the [Zigpoll Docs](https://docs.zigpoll.com/integrations/n8n).

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)
- [Zigpoll Docs](https://docs.zigpoll.com/integrations/n8n)