# LearnSQL — Interactive SQL & SQL Server Course

Learn SQL from absolute zero, in your browser, in **7 languages** — no installation, no build tools, no server required. 54 hand-crafted levels across 9 worlds, live schema diagrams and animations that show *what SQL actually does to your data*.

**Start learning now: [https://dani-devlop.github.io/LearnSQL/](https://dani-devlop.github.io/LearnSQL/)**

---

## ✨ What is this?

A self-contained, game-style SQL course that runs entirely in your browser — inspired by the way [learngitbranching.js.org](https://learngitbranching.js.org) teaches: you *watch* things happen instead of memorizing them. Every level:

1. **Explains the concept first** — what each keyword does, what its job is, how it works, in plain language — with a runnable example you can fire with one click (*"▶ Try it now"*).
2. **Explains the database map** — every table, its key columns, and how tables relate (foreign keys), before you write a line of code.
3. **Gives you a step-by-step mission** — a bullet list of exactly what to do.
4. **Validates your SQL like SQL Server** — row-by-row output comparison, dialect checks (no `LIMIT` — use `TOP`!), and teaching warnings for classic mistakes.

You write real T-SQL into an editor with autocomplete (keywords **and** live schema columns), press *Run*, see the result grid, then *Submit* to have your answer verified. Stars, XP, streaks and medals keep you moving.

## 🎬 Learn by watching, not memorizing

- **An interactive welcome tour** types a real query in front of you (letter by letter), presses Run, and walks you through the result grid, the live diagram, Submit and Hints with a spotlight on each part of the screen. Re-run it anytime with the **?** button.
- **Instant run feedback** — press *Run* and you immediately see either a clear **error card** (what failed, why, how to fix it, with the editor flashing) or a green **success card** with a *live preview of the changed table*: new rows highlighted green, changed cells yellow, deleted rows counted. No need to press Submit to see what your code did.
- **A living schema diagram** — the panel always shows the *current* state of your database with row counts per table. After each run it diffs against the previous state and animates slowly: created tables pop in green, dropped tables fade out as ghosts, new columns flash, and row-count badges pulse with `+N` / `-N`. On phones the panel opens automatically when the structure changes.

## 🌍 Languages

English · فارسی · Español · Français · Deutsch · Русский · 中文

Switch anytime with the 🌐 button (top right). The UI, all 54 levels, the glossary and the "what is a database?" primer are fully translated. Persian runs right-to-left automatically; everything else is left-to-right. Your progress is shared across languages.

## 🧭 SQL or SQL Server?

On first launch a short guide asks what you want to learn — **General SQL** (works with MySQL, PostgreSQL, SQLite…) or **SQL Server / T-SQL** (the Microsoft world: SSMS, Azure SQL). It explains:

- what a database actually *is*,
- the main database families (relational, document, key-value, wide-column, graph, time-series) with real examples,
- the difference between SQL (the language) and SQL Server (the product) — with a side-by-side syntax table (`TOP` vs `LIMIT`, `GETDATE()` vs `NOW()`, `IDENTITY` vs `AUTO_INCREMENT`…),
- a full roadmap for the path you pick.

You can switch paths anytime with the 🧭 button. The course teaches T-SQL syntax and shows a yellow *“behind the scenes”* note wherever a dialect differs — so you learn both at once.

## 📚 The curriculum

| World | Topic |
|---|---|
| **W0** | Start — databases, tables, `USE`, first `SELECT` |
| **W1** | DDL — `CREATE TABLE`, data types, `PRIMARY KEY`, `FOREIGN KEY`, `IDENTITY` |
| **W2** | DML — `INSERT`, `UPDATE`, `DELETE`, and the missing-`WHERE` traps |
| **W3** | DQL — choosing columns, aliases, `TOP`, `ORDER BY`, `DISTINCT` |
| **W4** | Filters — `WHERE`, `LIKE`, `IN`, `BETWEEN`, `NULL` logic |
| **W5** | Aggregates — `COUNT/SUM/AVG/MIN/MAX`, `GROUP BY`, `HAVING` |
| **W6** | JOINs — `INNER/LEFT/RIGHT/FULL` over a realistic shop database |
| **W7** | `UNION`, `CASE`, subqueries (with three equivalent solutions) |
| **W8** | `VIEW`, stored procedures, `EXEC`, `IDENTITY` in depth |

Plus: a **glossary**, a **one-page cheatsheet**, and a **free sandbox** with three seeded databases where you can test any query you like.

## 💾 Your progress is saved

Progress (solved levels, stars, XP, streak, theme, language, chosen path) is stored in your browser's **localStorage** — the same mechanism sites use with cookies. Close the tab, shut the computer down, come back tomorrow: everything is still there, per browser. You can also export/import your progress as a JSON file from ⚙ Settings (handy when switching browsers or devices).

## 🚀 Run it yourself

**Online:** just open the GitHub Pages URL — nothing to install.

**Offline:** download this repository (or the ZIP) and serve the folder statically:

```bash
# any one of these works
python3 -m http.server 3000      # then open http://localhost:3000
npx serve .
# or double-click run.bat (Windows) / run.sh (macOS & Linux)
```

There is **no build step** — plain HTML/CSS/JS with vendored libraries. Everything (even the SQL engine) is local, so the site works fully offline.

### Optional: a real SQL Server

The default engine is [sql.js](https://sql.js.org/) (SQLite compiled to WebAssembly) behind a **T-SQL shim** that translates your `TOP`, `GETDATE()`, `IDENTITY`, `NVARCHAR`, `[]`-quoting and more, and warns you where the simulation differs. If you want to run against a **real SQL Server**, the `server/` folder ships a tiny Node proxy + `docker-compose.yml`:

```bash
cd server && docker compose up -d
```

Then pick *“Real SQL Server”* in ⚙ Settings. If the container isn't running, the app silently falls back to the browser engine.

## 🗂 Project structure

```
index.html            learning page (levels)
sandbox.html          free-query sandbox
cheatsheet.en/fa.html one-page reference
content/
  levels/<lang>/      54 levels × 7 languages
  i18n/               UI dictionaries (494 keys × 7 languages)
  primer/             "What is a database?" guide × 7
  glossary/           term glossary × 7
  schema-notes/       database-map explanations × 7
  seeds/              the three practice databases (certdb, shopdb, workshopdb)
src/                  no-bundler ES modules (engine, T-SQL shim, validator, UI)
vendor/               sql.js + CodeMirror, vendored for offline use
server/               optional real-SQL-Server proxy (Docker)
tests/                validation suite (level solutions, dialect rules, reset/repair)
```

## 🧪 Testing

```bash
npm test   # 124 checks: every level's solution validates, starter code fails, dialect rules hold, reset/repair works
```

## 📖 Further reading

The curriculum follows the classic beginner path shared by these great resources — useful companions after (or alongside) the course:

- [W3Schools SQL Tutorial](https://www.w3schools.com/sql/)
- [Codecademy — Learn SQL](https://www.codecademy.com/learn/learn-sql)
- [LearnSQL.com](https://learnsql.com/)
- [Codédex — SQL](https://www.codedex.io/sql)
- [Microsoft — SQL Server tutorials](https://learn.microsoft.com/en-us/sql/sql-server/tutorials-for-sql-server?view=sql-server-ver17)
- [SQLServerTutorial.net](https://www.sqlservertutorial.net/)

## 🛠 Tech

Vanilla JavaScript (ES modules, no bundler) · [sql.js](https://sql.js.org/) WASM engine + custom T-SQL translation shim · CodeMirror 5 editor · hand-rolled CSS (dark/light themes, mobile-first responsive layout). Level content is data-driven JSON, so adding languages or levels never touches the engine.

## License

MIT — see [LICENSE](LICENSE).
