// Ready made requests for a video. The person puts their own thing where the brackets are.
export const WAYS = [
  { id: "text", name: "From words", icon: "pencil" }, { id: "image", name: "From a picture", icon: "image-file" }, { id: "pictures", name: "From several pictures", icon: "layers" },
  { id: "motion", name: "Copy a movement", icon: "users" }, { id: "style", name: "New style", icon: "magic-wand" }, { id: "change", name: "Change a video", icon: "product-demo" }, { id: "longer", name: "Make it longer", icon: "clock" },
] as const;
export type Way = (typeof WAYS)[number]["id"];
/** Ways that start from a video of the person. */
export const FROM_VIDEO: string[] = ["motion", "style", "change", "longer"];
export const IDEAS: { name: string; icon: string; way: Way; ratio: string; text: string }[] = [
  { name: "Product on a turntable", icon: "product", way: "text", ratio: "1:1", text: "Studio product film of [your product] turning slowly on a clean white table. Soft light from the left, gentle reflections, slow move towards the product. No text." },
  { name: "Splash", icon: "sparkline", way: "text", ratio: "9:16", text: "[Your drink] stands on a wet black stone while fresh water and fruit splash around it in slow motion. Bright back light, drops frozen in the air, close camera. No text." },
  { name: "Fresh from the kitchen", icon: "home", way: "text", ratio: "9:16", text: "Close view of [your dish] being finished by hand in a warm kitchen. Steam rises, sauce is poured slowly, shallow focus, natural sounds. No text." },
  { name: "Street interview", icon: "chat", way: "text", ratio: "9:16", text: "Phone footage on a busy street. A friendly person is asked what they think of [your product], laughs, shows it to the camera and answers in one short sentence. Natural light and street sounds." },
  { name: "Flight over the place", icon: "map-pin", way: "text", ratio: "16:9", text: "Smooth drone flight over [your place] at golden hour. It starts high above and comes down to the entrance, people walk in. Warm light, wide view. No text." },
  { name: "Walk through the door", icon: "shop-front", way: "image", ratio: "9:16", text: "The camera moves slowly forward into the room as if a visitor walks in. Small natural movements, light changes softly, nothing else is added." },
  { name: "Bring the picture to life", icon: "image-file", way: "image", ratio: "9:16", text: "Everything stays as it is in the picture. Hair, fabric and leaves move gently in the wind, the camera comes a little closer." },
  { name: "Opening the box", icon: "gift-card", way: "image", ratio: "9:16", text: "Two hands open the box on a wooden table, lift [your product] out and turn it to the camera. View from above, soft daylight, paper sounds." },
  { name: "Worn by a model", icon: "users", way: "pictures", ratio: "9:16", text: "The person in the first picture wears the item from the second picture, walks towards the camera in a bright street and turns once. Fashion film look." },
  { name: "Tiny world", icon: "globe", way: "text", ratio: "1:1", text: "A tiny handmade city on a desk. Small figures carry [your product] together like a big monument. Macro view, toy look, playful movement. No text." },
  { name: "Different season", icon: "calendar-event", way: "change", ratio: "9:16", text: "Keep the people, the movement and the camera. Change the season to winter with snow falling and warm light in the windows." },
  { name: "What happens next", icon: "startup-rocket", way: "longer", ratio: "9:16", text: "The scene goes on without a cut. The camera turns to [your product] and stops on it." },
];
