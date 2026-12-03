Next Cue offers **one adoptable next step** in an empty composer instead of sending messages for you.

- **Tab to accept**: the gray preview becomes an editable draft with the caret at the end; it is never sent automatically, and Enter still belongs to the composer.
- **Evidence-driven**: pending plans surface the remaining item, unverified edits prompt a test run, and passing checks suggest reviewing the change set before committing.
- **No overreach**: it never commits, switches branches, pushes, or opens a PR/MR, and only uses a target branch you named.
- **No missed hints**: typing, quotes, attachments, or completion menus only hide the preview; clearing the composer restores it without another request.

Rule hits skip the model; only thin evidence triggers one bounded background request with a recent-conversation summary, and nothing is written to the session log.
