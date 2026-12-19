/**
 * Admin's "View as a guest" links ([data-guest-view]): the demo in a tab of
 * its own, opened by script so that its "Back to Memoria" may close it again
 * (browsers only let a page close a tab a script opened). Where no tab
 * opens, the link works as usual.
 */
export function openGuestViewsInTabs() {
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    "a[data-guest-view]",
  )) {
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button)
        return;
      if (window.open(link.href, "_blank")) event.preventDefault();
    });
  }
}
