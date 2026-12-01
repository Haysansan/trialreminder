# Moving the repository to another GitHub account

Nothing in the code names a GitHub or Docker Hub account. Only these places do:

| Where | What to change |
|---|---|
| GitHub repository secrets | set them again in the new repository (they may not move with it) |
| Your local clone | `git remote set-url origin ...` |
| The server's clone (`~/trialreminder`) | `git remote set-url origin ...` |
| Report links | new repository URL |

Docker Hub does not need to change: the images can stay under the same Docker Hub
account, because `DOCKERHUB_USERNAME` / `DOCKERHUB_TOKEN` are just secrets.

## Option A: transfer (keeps history, Actions runs and a redirect from the old URL)

1. The new owner must be able to receive the repository (a teammate's personal
   account, or an organization where you can create repositories).
2. On GitHub: repository **Settings → General → Danger Zone → Transfer ownership**,
   type the new owner's user name, confirm. The teammate accepts by email.
3. In the new repository, open **Settings → Secrets and variables → Actions** and
   check that all secrets are there. Add any that are missing:
   `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, `SSH_HOST`, `SSH_USER`, `SSH_KEY`
   (and `SSH_PORT`, `DEPLOY_PATH` if you used them).
4. Update the remotes (old URLs redirect, but it is cleaner to change them):

   ```bash
   git remote set-url origin https://github.com/NEW_OWNER/trialreminder.git
   ```

   Run the same command on the server inside `~/trialreminder`.

## Option B: copy to a new repository (if a transfer is not possible)

1. The teammate creates an **empty** repository `trialreminder` (no README) and adds
   you as a collaborator with write access.
2. From your clone:

   ```bash
   git remote add new https://github.com/NEW_OWNER/trialreminder.git
   git push --mirror new
   git remote remove origin
   git remote rename new origin
   ```

3. The teammate (or you, as collaborator) sets the secrets again:

   ```bash
   gh secret set DOCKERHUB_USERNAME -R NEW_OWNER/trialreminder
   gh secret set DOCKERHUB_TOKEN    -R NEW_OWNER/trialreminder
   gh secret set SSH_HOST           -R NEW_OWNER/trialreminder
   gh secret set SSH_USER           -R NEW_OWNER/trialreminder
   gh secret set SSH_KEY            -R NEW_OWNER/trialreminder < ~/.ssh/trialreminder_deploy
   ```

4. Update the server's remote as in Option A, step 4.
5. Push any commit (or run the workflow from the **Actions** tab) and check that it
   goes green. Actions history from the old repository does not come along, so
   take the report screenshots from the new one.

## After moving

- Re-add branch protection on `main` (it is a repository setting).
- Update the GitHub link in the report.
