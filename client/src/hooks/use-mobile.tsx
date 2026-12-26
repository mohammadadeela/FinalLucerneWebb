import * as React from "react"

const MOBILE_BREAKPOINT = 768

/** Whether the screen is narrower than `width` (px). Known from the first drawing, so a phone never builds the wide layout first. */
export function useBelow(width: number) {
  const [below, setBelow] = React.useState(() => window.innerWidth < width)

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${width - 1}px)`)
    const onChange = () => setBelow(window.innerWidth < width)
    mql.addEventListener("change", onChange)
    onChange()
    return () => mql.removeEventListener("change", onChange)
  }, [width])

  return below
}

export function useIsMobile() {
  return useBelow(MOBILE_BREAKPOINT)
}
