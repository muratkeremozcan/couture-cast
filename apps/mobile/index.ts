// Story 6.15 P0-07: the bundle entry. A headless background wake (WorkManager after a reboot,
// a forced JobScheduler run) evaluates the bundle without rendering any route, so a module that
// only app/_layout.tsx imports is never evaluated there. expo-task-manager queues the task event
// until its JS listener exists and runs only tasks defined by then, so the ritual task is defined
// here, at bundle evaluation, for the headless run and the app alike.
import 'expo-router/entry'
// Story 6.15c: right after the Expo entry, which loads before React Native, so a Maestro run's
// development bundle hides LogBox before the first route renders. Placed ahead of the entry, it
// was the one start-up change between the last green Share-card native originals run (a013c1dec)
// and the red one on main (46999178069: the Release dialog's dark status bar icons, API 32).
import './src/lib/e2e-logbox'
import './src/lib/background-task'
