/** The compass bearing the camera looks along (0 is north, 90 is east). The scene tells it to the compass on the screen each time the view turns. */
export const facing = { deg: 0, tell: null as ((deg: number) => void) | null };
