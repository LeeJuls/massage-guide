# massage-guide

3D body, click where it hurts, get self-massage guidance for that spot and the muscles connected to it. en / ko / ja.

- Specs and architecture live in the Obsidian vault `E:\AI\Massage\Mass_Dosc` (`20_Specs`, `40_Architecture/Architecture.md`). Read the architecture and your spec before you start.
- Internal docs, code, comments, commit messages and messages between agents are in English. Only `10_Plan`, `50_Reports`, `README.md` and replies to the user are in Korean.
- Edit only the paths your spec gives you. Ids in `data/regions.json`, `muscles.json`, `bones.json` and `src/domain/schema.ts` belong to the control tower.
- Several sessions share this folder. Commit only your own paths: `git add <paths> && git commit -m "..." -- <paths>`. If `index.lock` exists, wait and retry. Then `git push`. Never force-push, reset, stash, clean, restore or `checkout --`.
- Do not change `package.json` dependencies; ask the control tower.
- Disposable files go in `E:\tmp\massage\`. Keep `C:` clean.
- Medical claims need an opened source. Never cite from memory.
- Commit format: `<area>: <what changed>`, areas `model`, `content`, `video`, `app`, `data`, `docs`, `release`.

Checks: `npm run typecheck`, `npm run validate` (add `-- --draft` while content is incomplete), `npm test`, `npm run test:e2e`.
