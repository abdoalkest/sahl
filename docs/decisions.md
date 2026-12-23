# SAHL decisions

## Settled on December 18, 2026

- Public services: transport, housing, study spots and offers. Restaurants and cafés have no public listing, details or browsable menu.
- Food is published from the provider dashboard as offers. Students order from an offer; pickup and delivery remain distinct. Online payment stays disabled until a real payment gateway is integrated and tested.
- Study spots are discovery only: area, campus proximity, category, photos, location, hours, Wi-Fi, power, amenities, confirmed prices, reviews and favourites. Neither study spots nor restaurants support table booking.
- No generated inventory, reviews, counts or financial results. An unavailable database is not an empty database.

## Removed on December 22, 2026

- Table booking is gone from the product, not hidden: the reservation models, the reservation and table routes, the provider table editor, the student booking panel and the tests are deleted, and migration `20261222160000_drop_table_booking` drops the tables. Study spots stay discovery only. Reason: the owner wants no paid path and no feature nobody asked for.
- A verification code goes to the mailbox only. There is no text-message path, no SMS provider and no SMS settings: the phone number is contact data. Reason: sending a text costs money.

## Before transactional launch

- Approve operating policies, the retention period and legal disclosures. Do not collect criminal-history material without a confirmed legal basis. Confirm local transport obligations and authorizations before allowing rides.
- Select a payment provider and approve settlement and refunds. Percentages in the specification are proposed only and have not been enabled.

## Public-site operating defaults

- Four services. Restaurants and cafes appear only under Offers, which distinguishes orderable food from admin-approved student discounts. Food offers record stock, price, pickup and delivery availability, delivery fee and prep time; each restaurant sets these because availability and fulfillment differ per offer. No restaurant inventory is seeded.
- Study spots are maintained by the property-owner role, the same account that lists flats: a place with desks to rent is the same business as a landlord, and the five-role model has no separate study-spot role. Each spot belongs to the account that created it (`/provider/study-spots`), drafts stay private, and nothing reaches the public catalogue until the desk approves it. Admins moderate through the same suspension and review paths as every other listing. *(This replaces the earlier "only admins maintain study spots" line, which the shipped route had already outgrown.)*
- Public browsing requires no account. Verify the student before a ride booking, housing request or food order to limit abuse and give providers an accountable counterparty. For housing, reveal contact information only to a signed-in, phone-verified student with a request for that specific property. Do not return contact fields on public endpoints.
- Publish reviews only after a completed experience on that service. Ride reviews belong to the completed trip rather than only to the driver. A completed housing request or fulfilled offer order provides the corresponding evidence. Admins review reported content. A discovery-only study spot has no platform transaction that establishes review eligibility; keep review creation disabled there until there is an approved visit-verification mechanism.
- Terms, privacy, transport and payment texts are bilingual drafts, with official or primary-source context where relevant. A local legal review and business details are required before publication as final policies. Trusted sources: [Egyptian PDPC](https://pdpc.gov.eg/en/laws-regulations), [ILO, road passenger transport through platforms](https://digitallabour.ilo.org/legislation/law-no-87-2018-regulating-road-passenger-transport-services-through-electronic), [Central Bank of Egypt, payment provider licensing](https://www.cbe.org.eg/en/payment-systems-and-services/payment-systems-and-services-oversight/psos-and-psps-licensing-rules).

## Accounts and sessions

- Five roles, four of them self-registerable. An admin account is never created from the public site: it is provisioned from the server with `npm run admin:create --workspace @sahl/api`, which prints the generated password once and stores only its scrypt hash.
- Each role registers through its own shape: a student supplies university, faculty, academic year and student number; a driver and a property owner supply a city; a restaurant owner supplies the business name, type, area, address and contact number, which creates an inactive business in `NOT_SUBMITTED` so nothing can publish before review.
- Passwords use scrypt with a per-user salt, and the parameters travel with the hash so the cost can be raised later without locking anyone out. A weak password is refused at the door: at least eight characters, with a letter and a number.
- Sessions are opaque random tokens in an HttpOnly, SameSite=Lax cookie; the database stores only their SHA-256. Revocation is a row update, and a suspended or deleted account loses access on its next request even if its cookie is still valid. Every state-changing request must come from this site, checked by Origin and Sec-Fetch-Site, so a cross-site post cannot ride a live session.
- Email and phone confirmation use six-digit codes that are hashed, single use, valid for ten minutes and limited to five attempts; requesting a new code voids the old one. Password reset ends every existing session.
- Codes go out by email only; there is no text-message path, because a text message costs money the project does not spend. The mobile number is contact data, confirmed by the desk by hand. Outside production the API logs the code and the client shows it in a clearly labelled development note, so the flow can be tested end to end. In production nothing is returned to the client and the server logs a warning instead: wiring a provider is required before real users can confirm anything.
