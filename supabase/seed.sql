-- CXAI Front Desk: starting data for the Mississauga office.
-- Run once after 0001_init.sql. Edit anything later in the dashboard under Settings.

insert into public.sites (name, address, timezone)
values ('NCRi / CXAi HQ', '5060 Spectrum Way, Mississauga, ON, Canada', 'America/Toronto');

insert into public.notices (site_id, title, body, requires_signature, sort_order)
select id, 'Health & Safety',
'YOUR PASS MUST BE WORN AT ALL TIMES.

PLEASE RETURN YOUR PASS AND SIGN OUT UPON LEAVING.

All visitors are subject to the Company''s Health & Safety regulations. In case of fire/emergency please report to the evacuation points for a roll call.

Smoking in designated areas only.', false, 1
from public.sites limit 1;

insert into public.notices (site_id, title, body, requires_signature, sort_order)
select id, 'Disclaimer',
'VISITOR DISCLAIMER & ACKNOWLEDGMENT

By signing below, I acknowledge that I am visiting NCRi Inc. / CX Ai Inc. at 5060 Spectrum Way. I agree to follow all posted safety rules, escort instructions, and site policies during my visit.

To the fullest extent permitted by law, I assume the ordinary risks of visiting the premises and release NCRi Inc. / CX Ai Inc. from liability for personal injury or property damage not caused by NCRi Inc. / CX Ai Inc.''s gross negligence or intentional misconduct. I also agree not to photograph, record, or disclose any confidential business information I observe without prior written permission.', true, 2
from public.sites limit 1;
