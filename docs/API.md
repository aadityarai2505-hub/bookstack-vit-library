# API guide

The local base URL is `http://127.0.0.1:3100`. Responses are JSON. The full OpenAPI 3.0 description is available at `GET /openapi.json`.

## Who is making the request?

For this local demo, send `X-User-Id` with a seeded member ID. Students use `student-01` or `student-02`, faculty use `faculty-01`, and staff use `staff-01`. This is a demo selector, not a verified login.

Catalogue browsing is public. Loan and staff actions require a known demo member.

## Routes

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/health` | Public | Check API and database |
| GET | `/openapi.json` | Public | Read the API specification |
| GET | `/me` | Demo member | Show the selected member |
| GET | `/books` | Public | Browse and search the catalogue |
| GET | `/books/{id}` | Public | Read a title and its availability |
| POST | `/books` | Staff | Add a catalogue entry |
| PATCH | `/books/{id}` | Staff | Edit or archive a title |
| GET | `/books/{id}/copies` | Staff | List physical copies |
| POST | `/books/{id}/copies` | Staff | Add a copy with a unique barcode |
| PATCH | `/copies/{id}` | Staff | Set copy status |
| POST | `/loans` | Student or faculty | Borrow an available copy |
| GET | `/loans/{id}` | Borrower or staff | Read a loan |
| POST | `/loans/{id}/return` | Borrower or staff | Record a return |
| POST | `/loans/{id}/renew` | Borrower | Extend an eligible loan once |
| GET | `/me/loans` | Demo member | List your current loans or history |
| GET | `/staff/loans` | Staff | List loans across the library |
| GET | `/staff/summary` | Staff | See inventory and overdue totals |

### Filters

- `GET /books` accepts `q`, `category`, `available=true|false`, `limit` and `offset`. Staff can also use `includeArchived=true`.
- `GET /me/loans` accepts `state=current|history|all`. History contains returned loans.
- `GET /staff/loans` accepts `state=active|overdue|returned|all`, `memberId` and `bookId`.
- Lists use `limit` from 1 to 100 and `offset` from 0. Paginated responses contain `items` and a `page` object.

## Borrow and return

Find the book first. The seed includes `os-concepts`, with two physical copies.

```cmd
curl.exe "http://127.0.0.1:3100/books?q=Operating"
curl.exe -X POST "http://127.0.0.1:3100/loans" -H "X-User-Id: student-01" -H "Content-Type: application/json" -d "{\"bookId\":\"os-concepts\"}"
curl.exe "http://127.0.0.1:3100/me/loans" -H "X-User-Id: student-01"
```

The checkout response includes a loan `id`. Use that ID in `POST /loans/{id}/return` or `POST /loans/{id}/renew`. These actions do not need a JSON body.

## Add a title and copy

For `POST /books`, send a JSON object such as:

```json
{
  "title": "Introduction to Algorithms",
  "author": "Cormen and colleagues",
  "category": "Computer Science",
  "isbn": "9780262046305"
}
```

Title, author and category are required. ISBN and description are optional. ISBNs are stored without spaces or hyphens and checked for a valid checksum. Different ISBN editions can have separate entries.

Use the returned book ID in `POST /books/{id}/copies` with `{"barcode":"VIT-NEW-001"}`. Copy status can be `active`, `maintenance` or `retired`. A copy on loan cannot change status until it is returned.

## Errors

Errors look like `{"error":{"code":"NO_COPY","message":"No copies are currently available."}}`.

- `400` means invalid input.
- `401` means the demo member is missing or unknown.
- `403` means the selected member cannot perform the action.
- `404` means the record was not found or the title is archived from public view.
- `409` means the action conflicts with the current state, such as an already borrowed book or a full borrowing allowance.
- `413` and `415` indicate an oversized body or an unsupported content type.
