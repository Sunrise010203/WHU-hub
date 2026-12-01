# AI Pages project choice

Keep both choices under the existing AI entry and leave browser-only Pages
unchanged. Selecting an existing repository lets the user resolve a branch or
commit and choose a publishable directory. Its prompt pins the commit, asks
for no local filesystem access, and uses the current project-bound pairing.

Selecting “本地项目（新建并部署）” requires a project name on the site. Its
prompt asks the Agent to identify the intended local directory, prepare a
static HTML or ZIP artifact, and use a pairing restricted to that name. Only
publish-ready files are committed under `site/`; the API does not execute a
build or upload framework source. The project is visible on campus and the
Pages URL is public.

Validate the package before creating a project. Store the created repository ID
per user and name so a retry can reuse it. Do not adopt pre-existing projects,
overwrite committed files, or replace or reactivate a different Pages release.
Verify the committed bytes before publishing. On success return both links.
