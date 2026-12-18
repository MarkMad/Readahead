// Android's back button. A browser has its own.

export async function onBackButtonPress(_handler: () => void): Promise<{ unregister(): Promise<void> }> {
  return { unregister: async () => {} }
}
