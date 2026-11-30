export const DISPLAY_PREFERENCES_KEY = 'couturecast.display-preferences'

/** Apply a saved override before CSS paints. Only fixed values reach the DOM. */
export function displayAppearanceScript(): string {
  return `(function(){try{var value=JSON.parse(localStorage.getItem(${JSON.stringify(DISPLAY_PREFERENCES_KEY)})||'null');var appearance=value&&value.appearance;if(appearance==='light'||appearance==='dark')document.documentElement.dataset.appearance=appearance}catch(e){}})()`
}
