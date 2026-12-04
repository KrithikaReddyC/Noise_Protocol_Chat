const observations = [];
export function recordJourneyEvent(detail) {
  if (!detail || typeof detail.stage !== 'string') return;
  const entry = { ...detail, at: detail.at || new Date().toISOString(), source: 'this_browser' };
  observations.push(entry);
  if (observations.length > 1000) observations.splice(0, observations.length - 1000);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('noise-journey-updated'));
}
if (typeof window !== 'undefined')
  window.addEventListener('noise-journey-event', (e) => recordJourneyEvent(e.detail));
export function localJourney(message) {
  return observations.filter(
    (e) =>
      (e.message_id && (e.message_id === message.id || e.message_id === message.message_id)) ||
      (e.client_id && e.client_id === message.client_id),
  );
}
