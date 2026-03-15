What this feature should be

An admin/support user opens a customer profile and sees:

who the user is

what company/account they belong to

what they have purchased or booked

billing and payment summary

lab usage/activity

support history

feedback history

subscriptions / entitlements

audit trail

linked objects they can drill into

This is not just a “user page.”
It should be a relationship hub for the whole platform.

Core idea

Build one main entity:

User

And link it to other objects:

Orders

Bookings

Invoices

Payments

Support Tickets

Feedback

Lab Sessions

Subscription Plans

Coupons / Credits

Organization / Tenant

Notifications

Audit Events

That gives you a reusable admin pattern across the dashboard.

Best admin experience
1. Global user search

Admin/support should be able to search by:

name

email

phone

company

order number

invoice number

ticket number

user ID

Search result should open the User 360 page.

2. User 360 page

Top section should show identity and quick actions.

Header card

Full name

Email

Phone

Company / tenant

Account status

User role

Signup date

Last login

Customer health tag

Support priority / plan

Quick actions:

View orders

View billing

View tickets

View labs

Impersonate/login-as-user

Suspend/reactivate account

Reset password / send invite

Add note

Recommended page layout
Section A: Profile summary

name

email

mobile

company

job title

country / timezone

signup date

last login

auth method

email verified

account status

Section B: Commercial summary

total orders booked

total amount billed

total amount paid

outstanding balance

active subscription

plan type

credits available

renewals due

Section C: Activity summary

labs booked

labs completed

active sessions

no-shows / cancellations

total hours consumed

last booked lab

favorite course/lab category

Section D: Support summary

open tickets

closed tickets

escalations

average resolution time

last support interaction

CSAT average

Section E: Feedback summary

product feedback count

support experience feedback count

latest submitted feedback

negative feedback alerts

Section F: Timeline

A unified timeline showing:

signup

orders placed

invoices issued

payments received

lab bookings

support tickets

feedback submissions

status changes

admin notes

This becomes the most useful part for support/admin.

Tabs to include

I would structure the page like this:

Overview

High-level summary, KPIs, latest activity

Orders

Linked orders table:

order number

date

product

amount

status

payment status

Billing

invoices

payments

refunds

credits

tax details

billing address

Bookings / Labs

booked labs

upcoming labs

completed labs

cancellations

usage history

Support

tickets raised

ticket statuses

assigned engineer

SLA issues

CSAT

Feedback

product feedback

support experience ratings

comments

Access & Security

login history

last IP

MFA status

password reset history

account locks

device/browser info

Notes & Audit

internal notes

admin actions

change history

Object linking model

Every widget should link deeper into the relevant admin area.

For example:

Orders booked = 12 → click opens Orders module filtered by this user

Open tickets = 2 → click opens Support Tickets filtered by this user

Outstanding balance = $400 → click opens Billing filtered by this user

Labs booked = 18 → click opens Bookings filtered by this user

That is what makes the page powerful.

Recommended KPIs on the overview card

Show compact cards at top:

Lifetime Value

Orders Booked

Amount Paid

Outstanding Due

Active Subscription

Open Tickets

Labs Booked

Last Login

These let support/admin understand the user immediately.

Suggested database relationships
users

id

tenant_id

name

email

phone

role

status

signup_date

last_login_at

timezone

country

email_verified

auth_provider

user_profiles

user_id

company_name

designation

billing_address

tax_id

notes

metadata_json

orders

id

user_id

order_number

order_type

total_amount

currency

status

created_at

invoices

id

user_id

order_id

invoice_number

billed_amount

paid_amount

due_amount

status

issued_at

due_at

payments

id

user_id

invoice_id

amount

method

status

paid_at

lab_bookings

id

user_id

order_id

lab_id

lab_name

booking_date

session_start

session_end

status

duration_minutes

support_tickets

id

user_id

ticket_number

status

severity

assigned_to

created_at

resolved_at

feedback_items

id

user_id

type

category

status

created_at

support_feedback

id

user_id

ticket_id

rating

comments

created_at

user_audit_events

id

user_id

event_type

actor_type

actor_id

payload

created_at

Admin roles and access

Not everyone should see everything.

Support agent

Can view:

profile

orders summary

bookings

tickets

basic billing snapshot

Cannot:

edit financial records

see sensitive payment internals unless allowed

Billing admin

Can view/edit:

invoices

payments

refunds

tax details

Super admin

Full access

Product/admin ops

Can view:

feedback

usage

plan/subscription

account health

Important security controls

Because this is sensitive, include:

role-based field visibility

masking of payment details

audit log for every admin view/edit

impersonation logging

internal note segregation

export permission controls

Best UX pattern

Do not put all raw data on one long page.

Use:

top summary cards

left profile panel

central tabs

right quick-actions / recent events panel

That gives admins speed without clutter.

Recommended overview widgets

On the main page, I’d include these:

Profile card

Identity + status

Revenue card

lifetime spend

due amount

last payment

Usage card

total lab bookings

active labs

hours consumed

Support card

open tickets

escalations

last ticket status

Engagement card

last login

last order

last feedback

CSAT trend

Smart flags to highlight

Add badges/alerts like:

High-value customer

Payment overdue

Frequent cancellations

Multiple failed logins

Open P1 ticket

Negative CSAT

At-risk renewal

VIP account

These help support prioritize.

Recommended quick actions

From the user page:

Create support ticket

Add admin note

Resend invoice

View subscription

Extend booking access

Reset password

Verify account

Credit wallet

Suspend/reactivate user

API structure

Example admin APIs:

GET /api/admin/users

GET /api/admin/users/{id}

GET /api/admin/users/{id}/overview

GET /api/admin/users/{id}/orders

GET /api/admin/users/{id}/billing

GET /api/admin/users/{id}/bookings

GET /api/admin/users/{id}/tickets

GET /api/admin/users/{id}/feedback

GET /api/admin/users/{id}/audit

POST /api/admin/users/{id}/notes

POST /api/admin/users/{id}/actions/reset-password

POST /api/admin/users/{id}/actions/suspend

Best implementation approach

Build this as a User 360 aggregator layer, not as one giant query directly in the UI.

Use:

user service

order service

billing service

booking service

support service

feedback service

audit service

Then an admin-facing aggregation endpoint composes the summary.

That keeps it scalable.