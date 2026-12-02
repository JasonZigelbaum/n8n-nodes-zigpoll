# n8n-nodes-zigpoll

This is an n8n community node. It lets you use Zigpoll in your n8n workflows.

Zigpoll is a contextual survey platform that lets you understand what customers think & feel about your product by running highly targeted surveys inside and outside of your product at key moments.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/reference/license/) workflow automation platform.

[Installation](#installation)  
[Operations](#operations)  
[Credentials](#credentials) <!-- delete if no auth needed -->  
[Compatibility](#compatibility)  
[Usage](#usage) <!-- delete if not using this section -->  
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

Please check out the [Zigpoll Docs](https://docs.zigpoll.com/integrations/n8n) for more information on how to use the integration.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)
- [Zigpoll Docs](https://docs.zigpoll.com/integrations/n8n)