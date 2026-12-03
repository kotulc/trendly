# Using Trendly

Trendly loads the host site's configuration, Markdown posts, drafts, and media from the repository you open. It reads RSS, Atom, and JSON Feed subscriptions configured in that repository's `feeds.yaml`, or your own subscriptions when you sign in. Use an external editor or agent to edit posts, and use Trendly to publish or unpublish from a GitHub branch.

## Open a repository

Run `npm ci` and `npm run dev` from the Trendly project folder and open the address Vite prints. On Windows PowerShell, use `npm.cmd` in place of `npm` if necessary. The app opens an example repository so you can try it immediately.

Select the **Source repository** card at the top of the sidebar to open **Repository settings**. The site title comes from `mndsite.yaml`. Use the navbar's **Sync repository** button to reload the current repository and the GitHub icon to open its repository page in a new tab. For local folders, the link comes from `repo_url` in `mndsite.yaml`.

- **Open folder** selects a checkout from your computer. Choose the folder containing `mndsite.yaml`. In Chrome and Edge, **Live local checkout** checks the working tree about every two seconds while the tab is visible and checks again when you return to the tab. Keep editing the same checkout with your editor or agent. In Firefox, **Imported snapshot** shows the selected files. Use **Reopen folder** after saving edits.
- **Open GitHub** accepts a public repository as `owner/repository` or its GitHub URL. Enter a branch, tag, or commit, or leave the ref blank for the default branch. Trendly reads the posts, media, and config from one commit and shows the loaded repository, ref, and full commit SHA in **Repository settings**. The page URL retains the remote selection so it can be reopened or shared. Use **Sync repository** to resolve a branch again. For a private repository, use a local checkout.

### Sign in

When Trendly runs with its service (`npm run dev:full` or a Vercel deployment), select the sign-in icon in the navbar to sign in with GitHub. During local development you can also sign in without GitHub; see [local testing](testing.md). Signing in gives you:

- **My subscriptions**, a personal list that drives **External feeds** and **Subscriptions**. With no subscriptions yet, **External feeds** offers to import the repository's `feeds.yaml`. The list menu in **Subscriptions** switches to editing `feeds.yaml`.
- Bookmarks, likes, and read state saved to your account.
- Indexed search across your subscriptions.
- Saving to GitHub without a pasted token, when the service has a GitHub App.
- Feeds recommended by the sites you subscribe to.

Opening a repository while signed in publishes its site feed (`feed.json` under `rss.site_url`) to the Trendly index so others can find and subscribe to it. The sidebar shows **Feed indexed** when it succeeds. The feed must already be deployed. Select the sign-out icon to sign out.

### Save to GitHub

Browsing public repositories requires no token. Saving works on public repository branches you can push to.

| When | How Trendly saves |
|---|---|
| Signed in with GitHub, and the service has a GitHub App | Commits as your account. If asked, select **Grant access on GitHub**, choose the repository, and save again. |
| Signed out, or no GitHub App or service | Paste a personal access token in the save dialog. A fine-grained token needs **Contents** read and write access to the repository. Trendly sends it directly to GitHub for that operation. |

To set up the GitHub App, see [GitHub sign-in](testing.md#github-sign-in). Saving through your account edits posts and config files up to about 1 MB. Trendly submits a commit against the loaded branch head, so a concurrent push requires you to refresh and review the change again. GitHub branch protection still applies. Tags and commit SHAs open for browsing. [GitHub token permissions](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents) · [GitHub commit API](https://docs.github.com/en/graphql/reference/commits#createcommitonbranch)

## Browse and preview

Search from the header to filter the current view. Press `/` to focus the search field. In **External feeds** or **Subscriptions**, the navbar refresh button reloads feeds; on other pages it syncs the repository or reopens the folder.

In **External feeds**, signed-in search shows ranked results with matching excerpts from your indexed subscriptions. Signed out, search filters the loaded entries in the browser. Use **Relevance** to return to ranked order after sorting by date. Posts and Site feed always search in the browser.

In **Posts** and **Site feed**, select a publisher or citation in the sidebar to filter the cards. Select **All publishers** to clear that filter.

- **Posts** shows the repository's Markdown. Search the text or filter by tag or status. Tags and metadata chips such as `essay` appear beside the media chip in lowercase, with spaces between words. Filter by the **Draft** status to see unpublished posts. Select a post to open it at full column width and see its summary and content.
- **Site feed** previews dated posts selected by `feed.include` in `mndsite.yaml` and uses the same filters as Posts. Posts with `status: draft` appear as **Draft** for review. Select **Publish** or **Unpublish** to change their preview and **Save changes** to write the status to each post. Use **Posts** to work with the rest of the repository.
- **External feeds** reads RSS, Atom, and JSON Feed subscriptions from `feeds.yaml`, or from **My subscriptions** when signed in. Select a subscription in the sidebar, search, filter by tags provided by the feed or by media type, and sort newest or oldest first. Opening an entry marks it read; use the envelope button to mark it unread. Signed in, use the bookmark and heart buttons to save entries. **Show entries** filters to **Unread**, or shows your **Bookmarks** or **Likes**, including entries that have left their feeds.
- **Subscriptions** lists feeds by URL. Filter by subscription status or format, and sort by name or feed entry count. Expand a feed card to edit its subscription or inspect a loading error. Signed in, the subscription switch adds or removes the feed from your account immediately, and cards note feeds listed in the repository's `feeds.yaml` or recommended by your subscriptions.

## View media in expanded cards

Expanding a card loads its images, attached audio and video players, and supported YouTube and Vimeo embeds. Use the player's controls to start playback. Playback depends on the browser's file format support and whether the publisher makes the media available to other sites. **Open full post** takes you to the publisher's page when the feed has only an excerpt or playback is blocked.

For your own Markdown posts, use `![Description](photo.jpg)` for an image and `[Watch the clip](clip.mp4 "embed")` for a player. You can use a repository-relative media file or a public URL.

## Edit feed settings and subscriptions

Use **Feed settings** above the Site feed filters to edit the public Feed path, included Markdown paths, and public site URL. In **Subscription settings**, set or clear the **Feed proxy URL** for feeds that block direct browser requests. The **mndsite.yaml** and **feeds.yaml** sections open by default and show the saved YAML or a preview of pending changes. Select the filename to collapse the section. **Subscriptions** shows configured subscriptions, the host site's JSON Feed, and citations marked `kind: rss`, `kind: atom`, or `kind: jsonfeed`, or linked directly to an identifiable feed URL. Use a card's subscription switch or select **Add subscriptions** to enter another feed URL.

These steps edit the repository's `feeds.yaml`; signed in, choose its entry in the **Subscriptions** list menu first. Signed out, subscription changes take effect in **External feeds** for the current session. You can close either settings dialog and keep editing or browsing. **Save changes** and **Discard changes** are available on the page while edits are pending. Saving applies the settings fields together with pending publication or subscription changes. Local saves use browser write access, and GitHub saves follow [Save to GitHub](#save-to-github). The config section shows the full YAML file and highlights additions and removals inline. Removing a subscription leaves post citations intact.

With a read-only folder import, clicking the **Save changes** link starts the download and closes the dialog. To choose the checkout directly, right-click the link and choose **Save Link As**, then choose your repository root and replace the file with the displayed filename. Reopen the folder to load the updated config. To get a location prompt from a regular click, enable **Always ask you where to save files** in Firefox’s download settings.

## Update or publish a post

Edit Markdown files in the repository. A live local checkout updates after the files are saved. For an imported snapshot, reopen the folder.

Write each post where it will be published, with `status: draft` in its frontmatter until it is ready. mndsite leaves drafts out of the public site, search, and feeds.

| Action | Edit to the post | Result after the next build |
|---|---|---|
| Publish | Removes `status: draft`; adds today's `date` if none is set | Page, Feed, RSS, and JSON Feed |
| Unpublish | Sets `status: draft` | Removed from the public site and feeds |

The file and its URL never change, so republishing keeps the same RSS item ID. The **Publish** and **Unpublish** buttons in **Site feed** change the preview for the open workspace session, and **Save changes** writes the pending edits to the posts, together with any feed settings change. In **Posts**, the publish button saves one post right away. Both work with a local folder that has write access or a writable GitHub branch, which receives a single commit. In the example workspace, try selecting **Publish** on **A quieter reading list**.

Drafts in public repositories remain visible on GitHub. Asset files are published whether or not the posts using them are drafts. A post needs a valid publication date and a path selected by `feed.include` to appear in the public feed.

Set `feed.path` to the public Feed URL path and use `feed.include` to choose content-relative paths in `mndsite.yaml`. Add `rss.site_url` with the full public base URL to generate `rss.xml` and `feed.json`. MndSite also publishes the subscriptions in `feeds.yaml` as `feeds.opml`, the site's recommended feeds. Once MndSite deploys the site, open **Subscriptions** and use the subscription switch beside the host site's feed URL. [MndSite](https://github.com/kotulc/mndsite)
