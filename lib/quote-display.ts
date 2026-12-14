export function endpointForDisplay(endpoint: string): string {
  if (/\s/.test(endpoint)) return endpoint;
  try {
    return new URL(endpoint).toString();
  } catch {
    return endpoint;
  }
}
