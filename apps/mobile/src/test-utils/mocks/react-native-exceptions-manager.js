// Expo LogBox imports the native error reporter. Browser tests keep errors on the console
// so the existing unexpected-console guard still observes them.
export default {
  handleException(error) {
    console.error(error)
  },
}
