/** Sends the browser to another site's page: where the payment provider takes the card. */
export function leaveFor(address: string): void {
  window.location.assign(address);
}
