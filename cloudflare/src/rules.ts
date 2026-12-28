// Content rules copied from cleaner.py and educator.py without changes.

export const INAPPROPRIATE_KEYWORDS = [
  "kill", "killing", "murder", "gun", "shoot", "shooting", "violence", "violent",
  "fight", "fighting", "war", "battle", "blood", "gore", "death", "dead",
  "weapon", "bomb", "explosion", "terrorist",
  "adult", "explicit", "sexy", "nude", "naked", "porn",
  "sex", "sexual", "nsfw",
  "scary", "horror", "creepy", "nightmare", "ghost", "demon", "evil",
  // "Gummy" keeps its capital letter as in cleaner.py, where the text is
  // lower-cased first, so it never matches there either.
  "jumpscare", "terrifying", "haunted", "Gummy",
  "drug", "drugs", "alcohol", "beer", "wine", "smoking", "cigarette",
  "weed", "marijuana", "cocaine",
  "suicide", "self harm", "eating disorder", "anorexia",
  "grand theft auto", "mortal kombat", "call of duty", "battlefield",
  "doom", "resident evil",
  "bullying", "harassment", "hate speech",
];

export const SAFE_CHANNELS = new Set([
  "UCX6OQ3DkcsbYNE6H8uQQuVA", // Blippi
  "UCBcRF18a7Qf58cCRy5xuWwQ", // Dave and Ava
  "UC4a-Gbdw7vOaccHmFo40b9g", // Khan Academy Kids
  "UCsooa4yRKGN_zEE8iknghZA", // TED-Ed
  "UCiTnKaMLJv5JL9T-YCRFpXg", // National Geographic Kids
  "UCzvQZ1p_-AXhpHzOlJSKVsA", // Kids Learning Tube
  "UCSN8_oBQMGFWYE7I0D-Oe3Q", // Super Simple Songs
  "UCddiUEpeqJcYeBxX1IVBKvQ", // Peppa Pig
  "UCbCmjCuTUZos6Inko4u57BA", // CoComelon
]);

export const TRUSTED_EDUCATIONAL_CHANNELS: Record<string, string> = {
  "UC9T7P4WqY57b32wR31v0rOg": "Numberblocks",
  "UC_s74qN3wR9g7-18Z7nN7-g": "Alphablocks",
  "UC4a-Gbdw7vOaccHmFo40b9g": "Khan Academy Kids",
  "UCtlcIZVBdFPSAtCoNZsTusg": "Learn with Zakaria - تعلم مع زكريا",
  "UCWIdqSQekeGmUWlSFeCiEnA": "Osratouna TV - قناة أسرتنا",
  "UCsooa4yRKGN_zEE8iknghZA": "TED-Ed",
};

export const EDUCATIONAL_QUERIES: Record<string, string[]> = {
  english_phonics_ks1: [
    "jolly phonics letter sounds phase 2 and 3",
    "read write inc set 1 sounds phonics",
    "blending and segmenting cvc words phonics year 1",
  ],
  english_reading_ks1: [
    "oxford reading tree level 1 read aloud",
    "high frequency words year 1 common exception words",
    "reading simple sentences year 1 uk",
  ],
  maths_number_ks1: [
    "numberblocks counting to 20",
    "number and place value year 1 tens and ones",
    "ordering numbers 1 to 50 year 1",
  ],
  maths_operations_ks1: [
    "numberblocks addition and subtraction",
    "adding and subtracting within 20 year 1",
    "number bonds to 10 and 20 year 1",
  ],
  maths_shapes_ks1: [
    "2d and 3d shapes year 1 uk",
    "numberblocks shapes and patterns",
    "counting in 2s 5s and 10s year 1",
  ],
  science_ks1: [
    "animals including humans year 1 science",
    "plants and everyday materials year 1 science",
    "seasonal changes autumn winter spring summer ks1",
  ],
  arabic_supplementary: [
    "تعليم الحروف الهجائية العربية للاطفال مع التشكيل",
    "قراءة كلمات ثلاثية للصف الاول الابتدائي",
    "تعليم الارقام العربية للاطفال",
  ],
  islamic_supplementary: [
    "تعليم سورة الفاتحة وقصار السور للاطفال",
    "الاداب الاسلامية والاذكار للاطفال",
    "تعليم الوضوء والصلاة للاطفال",
  ],
};

export const HARMFUL_KEYWORDS = [
  "scary", "horror", "violence", "fight", "gun", "killing", "adult",
  "spooky", "creepy", "ghost", "death", "blood", "monster", "prank",
  "kiss", "boyfriend", "girlfriend", "crying", "police", "jail", "thief",
  "bad word", "مخيف", "رعب", "عنف", "قتال", "سلاح", "موت", "دم", "وحش", "شرطة",
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Python's re \b on str is Unicode-aware; these lookarounds do the same.
const KEYWORD_PATTERNS = INAPPROPRIATE_KEYWORDS.map(
  (k) => [k, new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(k)}(?![\\p{L}\\p{N}_])`, "u")] as const,
);

/** Same check as cleaner.is_inappropriate_for_kids. Returns the matched keyword, or null. */
export function inappropriateKeyword(title: string, description = "", channelId = ""): string | null {
  if (SAFE_CHANNELS.has(channelId)) return null;
  const text = `${title} ${description}`.toLowerCase();
  for (const [keyword, pattern] of KEYWORD_PATTERNS) {
    if (pattern.test(text)) return keyword;
  }
  return null;
}

/** Same check as educator.search_educational_videos: substring match on the title. */
export function isHarmfulTitle(title: string): boolean {
  const t = title.toLowerCase();
  return HARMFUL_KEYWORDS.some((w) => t.includes(w));
}
