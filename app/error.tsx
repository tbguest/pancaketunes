"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";

/**
 * Catch-all for anything that isn't handled closer to the source: a failed read
 * from GitHub, a missing env var, a dropped connection, or a save from a tab
 * that predates the current deployment. Next hides server messages in
 * production, so only claim a cause when we can actually tell.
 *
 * The button does a full reload rather than calling `reset()`, because a tab
 * left over from an old deployment stays broken until it loads the new code.
 */
export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  const outdated = unstable_isUnrecognizedActionError(error);

  return (
    <div className="stack">
      <h2>{outdated ? "This page is out of date" : "Something broke"}</h2>
      <p className="meta">
        {outdated
          ? "The app was updated after you opened this page, so your change was not saved. Reload, then make it again."
          : "This page hit an unexpected error. If you were saving a change, reload and check whether it went through."}
      </p>
      {error.digest && <p className="meta">Error code: {error.digest}</p>}
      <button type="button" className="btn btn-block" onClick={() => window.location.reload()}>
        Reload page
      </button>
    </div>
  );
}
