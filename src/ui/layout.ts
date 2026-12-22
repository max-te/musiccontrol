/**
 * Windows wide enough for the sidebar and the player bar. The height excludes phones in landscape,
 * which can be wider than 900 px. The media queries in tokens.css and Library.svelte match this one.
 */
export const WIDE_QUERY = '(min-width: 900px) and (min-height: 500px)';

/** Wide windows that also have room for the queue in its own column. */
export const DOCKED_QUEUE_QUERY = '(min-width: 1200px) and (min-height: 500px)';
