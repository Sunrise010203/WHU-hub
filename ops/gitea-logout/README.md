# WHU-hub linked sign-out

The portal invalidates its own session with a CSRF-protected POST. The browser then posts to the Git virtual host. The Caddy bridge accepts only the production portal Origin, forwards to Gitea 28.2's native sign-out route, relays its cookie deletions, and returns the browser to the portal. The bridge does not exchange passwords or OAuth tokens.

For the two production domains in this directory, install the Caddy snippet in `/etc/caddy/whu-logout/`, import `route.caddy` inside the Git virtual host, and validate/reload Caddy before setting `GITEA_LOGOUT_BRIDGE_ENABLED=true` in the portal environment. Deploy the updated portal backend and web build together. Keep the flag off on instances without a matching proxy route.

Verify with a browser account that used “Remember This Device”: after portal sign-out, refresh the portal and click sign-in again. The native login form must appear and allow a new manual sign-in. A direct GET or a POST from the Pages origin must return 403.
