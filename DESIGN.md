# BookStack design

## Start with the library workflow

A student needs to know whether a book can be borrowed before coming to the library. Staff need to distinguish a title from the physical copies on the shelf. If the library owns three copies of a textbook, one can be borrowed while the other two remain available.

The API assumes one library, one borrower per copy and one active copy of a given title per member. Borrowing through the API records a checkout immediately. In a real library, the desk would need to confirm the physical handover.

## Architecture

```text
HTTP client → Node HTTP routes → library service → SQLite
                                  ↘ OpenAPI description
```

`src/app.js` reads requests and sends JSON. `src/library.js` contains the library rules. `src/database.js` opens the database and runs the SQL migrations in order.

Node’s built-in HTTP and SQLite modules keep local setup small. Synchronous database calls are a reasonable fit for this single-instance prototype. A busy campus service would benefit from a shared database and an asynchronous application layer.

## Data model

| Table | What it stores |
| --- | --- |
| `members` | Students, faculty and library staff |
| `books` | A catalogue entry for a title and edition |
| `copies` | Each physical copy, its barcode and condition status |
| `loans` | The copy, borrower, checkout and due times, return details and renewal count |
| `schema_migrations` | Which SQL migrations have run |

Availability is calculated from active copies without an open loan. That avoids keeping a separate number in sync. A partial unique index allows only one open loan per copy.

## Library rules

- Students can borrow up to three books for 14 days. Faculty can borrow up to five for 28 days.
- A member can renew a loan once, before its due time. Renewal extends the existing due date by the same loan period.
- Checking availability and creating the loan happen in one transaction. Two requests cannot both borrow the last copy.
- A borrower or staff member can record a return. The loan keeps the time and the member who recorded it.
- Staff can put a copy into maintenance or retire it once it is returned. Retired copies cannot be restored.
- Archiving a title removes it from public discovery and prevents new loans. Existing loans can still be returned.
- Overdue status is calculated from the current time and due date. No background job is required.

These are example policies. VIT’s actual loan periods and limits can be substituted when confirmed. Reservations, fines and notifications are outside this version.

## API and identity

The API uses JSON and HTTP status codes. The route guide is in [docs/API.md](docs/API.md), and the server exposes an OpenAPI document at `/openapi.json`.

For local exercises, `X-User-Id` selects a seeded member. The service looks up the role and checks ownership for loan actions. The header does not prove who is making a request, so a real deployment needs verified accounts and member provisioning.

## Running it

The database is a local SQLite file. Keep it on persistent storage and run one application instance against it. Backups, monitoring, account management and data retention need to be planned before a campus rollout.
