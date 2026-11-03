/** The limits the Design Doctor and the stability verdict judge a design by. The defaults are the commonly quoted hobby-rocketry values. */
export interface Thresholds {
  minMargin: number; // stability margin in calibers below which a design is "marginal" (half of it is "unstable")
  maxMargin: number; // above this the rocket is "very stable" and will weathercock
  minFlutter: number; // fin flutter margin (flutter speed / actual speed)
  landingWarn: number; // m/s: a warning above this landing speed
  landingDanger: number; // m/s: an error above this landing speed
  railMin: number; // m/s: slowest comfortable speed leaving the rail
  twrMin: number; // thrust-to-weight ratio
  windLimit: number; // m/s: the strongest steady wind you launch in
}
export const DEFAULT_THRESHOLDS: Thresholds = { minMargin: 1, maxMargin: 2.5, minFlutter: 1.5, landingWarn: 6, landingDanger: 7, railMin: 15, twrMin: 5, windLimit: 8 };
