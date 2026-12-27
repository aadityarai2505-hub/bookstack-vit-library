# BookStack

BookStack is a small backend for VIT’s library. A student can check whether a textbook has a copy available, borrow it and see their loan history. Library staff can update the catalogue and see which copies are out or overdue.

This project is an API. There is no graphical website.

## Try the demo

Install Node.js **22.13 or newer**. Node 24 is recommended. The project uses built-in Node modules and SQLite, so there are no packages to install.

Open a terminal in this folder and run:

```sh
node scripts/demo.js
```

The demo starts a temporary library API, finds a textbook, borrows a copy, returns it and shows the staff summary. It closes automatically. It won’t change your saved library data or need a second terminal.

## Run the API yourself

```sh
node scripts/setup.js
node src/server.js
```

Keep that terminal open. The API listens at [http://127.0.0.1:3100](http://127.0.0.1:3100). Try the [catalogue](http://127.0.0.1:3100/books), [health check](http://127.0.0.1:3100/health) or [OpenAPI document](http://127.0.0.1:3100/openapi.json) in a browser.

Setup applies migrations and adds example books, copies and members. It can be run again without duplicating the sample records. The server also applies pending migrations at startup.

### Try a request on Windows

In a second Command Prompt, use `curl.exe`:

```cmd
curl.exe "http://127.0.0.1:3100/books?q=Operating"
curl.exe "http://127.0.0.1:3100/me/loans" -H "X-User-Id: student-01"
curl.exe "http://127.0.0.1:3100/staff/summary" -H "X-User-Id: staff-01"
```

The demo members are `student-01` (Harshil), `student-02` (Meera), `faculty-01` (Dr. Rao) and `staff-01` (Library Desk). The header selects a demo member. It does **not** verify identity. Keep this version local until a real account system is integrated.

See [docs/API.md](docs/API.md) for borrowing, returning and staff examples.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3100` | API port |
| `HOST` | `127.0.0.1` | Listening address |
| `DB_PATH` | `./data/bookstack.sqlite` | SQLite file, relative to the current folder |

Set these in your shell or copy `.env.example` to `.env`. To load the file explicitly, run `node --env-file=.env scripts/setup.js` and `node --env-file=.env src/server.js`.

## Tests

```sh
node --test
```

The tests use temporary databases and real HTTP requests. They cover availability, the last copy, borrowing limits, renewals, returns, overdue reports and staff changes.

## Further reading

- [DESIGN.md](DESIGN.md) explains the data model, rules and trade-offs.
- [docs/API.md](docs/API.md) lists the routes and example requests.
- [AI_USE.md](AI_USE.md) records how AI helped with the project.

This is a local, single-instance prototype. A campus deployment would need verified accounts and persistent hosting for the database.
