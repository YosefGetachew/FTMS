import { COUNTRIES, SMALL_COUNTRIES } from "./worldMapData";

/*
  Destinations are typed as free text ("Kenya", "Nairobi, Kenya", "USA",
  "Kenya and Uganda", "IGAD"). This turns that text into map countries.
  A trip that names several countries counts once for each of them.
*/

export const normalizeDestination = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^the /, "");

// Other spellings, capital and major cities, and organizations by host country.
const ALIASES = {
  "United States": [
    "usa", "us", "u s", "u s a", "america", "united states", "united states of america",
    "washington", "washington dc", "washington d c", "new york", "new york city",
    "chicago", "boston", "san francisco", "los angeles", "atlanta", "houston", "seattle",
    "iowa", "texas", "california", "florida", "world bank", "imf",
  ],
  "United Kingdom": [
    "uk", "u k", "britain", "great britain", "england", "scotland", "wales",
    "northern ireland", "london", "manchester", "edinburgh", "oxford", "cambridge",
  ],
  "United Arab Emirates": ["uae", "u a e", "emirates", "dubai", "abu dhabi", "sharjah"],
  "South Korea": ["korea", "s korea", "republic of korea", "korea republic", "korea south", "seoul", "busan"],
  "North Korea": ["n korea", "dprk", "pyongyang"],
  "DR Congo": [
    "drc", "dr congo", "d r congo", "congo dr", "congo drc", "democratic republic of congo",
    "democratic republic of the congo", "congo kinshasa", "kinshasa",
  ],
  "Republic of the Congo": ["congo brazzaville", "republic of congo", "brazzaville"],
  "Côte d'Ivoire": ["ivory coast", "cote d ivoire", "cote divoire", "abidjan"],
  Turkey: ["turkiye", "istanbul", "ankara", "antalya"],
  Netherlands: ["holland", "amsterdam", "the hague", "hague", "rotterdam", "wageningen", "utrecht"],
  Czechia: ["czech republic", "czech", "prague"],
  Eswatini: ["swaziland", "mbabane"],
  Myanmar: ["burma", "yangon", "naypyidaw"],
  Russia: ["russian federation", "moscow", "saint petersburg", "st petersburg"],
  Iran: ["persia", "tehran"],
  Syria: ["damascus"],
  Vietnam: ["viet nam", "hanoi", "ho chi minh city"],
  Laos: ["lao", "lao pdr", "vientiane"],
  Tanzania: ["dar es salaam", "dar es salam", "arusha", "dodoma", "zanzibar"],
  Kenya: ["nairobi", "mombasa", "kisumu", "nakuru", "eldoret"],
  Uganda: ["kampala", "entebbe", "jinja"],
  Rwanda: ["kigali"],
  Burundi: ["bujumbura", "gitega"],
  Djibouti: ["igad"],
  Somalia: ["mogadishu"],
  Somaliland: ["hargeisa", "berbera"],
  Sudan: ["khartoum"],
  "South Sudan": ["juba"],
  Eritrea: ["asmara"],
  Egypt: ["cairo", "alexandria", "sharm el sheikh"],
  Libya: ["tripoli"],
  Tunisia: ["tunis"],
  Morocco: ["rabat", "casablanca", "marrakech", "marrakesh"],
  Algeria: ["algiers"],
  Nigeria: ["abuja", "lagos", "ibadan"],
  Ghana: ["accra", "kumasi"],
  Senegal: ["dakar"],
  "Burkina Faso": ["ouagadougou"],
  Mali: ["bamako"],
  Niger: ["niamey"],
  Benin: ["cotonou"],
  Togo: ["lome"],
  Cameroon: ["yaounde", "douala"],
  Gabon: ["libreville"],
  Zambia: ["lusaka"],
  Zimbabwe: ["harare", "bulawayo"],
  Malawi: ["lilongwe", "blantyre"],
  Mozambique: ["maputo"],
  Botswana: ["gaborone"],
  Namibia: ["windhoek"],
  Madagascar: ["antananarivo"],
  Angola: ["luanda"],
  "South Africa": ["johannesburg", "pretoria", "cape town", "durban", "rsa"],
  "Saudi Arabia": ["ksa", "riyadh", "jeddah", "mecca", "makkah", "medina"],
  Qatar: ["doha"],
  Kuwait: ["kuwait city"],
  Oman: ["muscat"],
  Jordan: ["amman"],
  Lebanon: ["beirut"],
  Israel: ["tel aviv", "jerusalem"],
  Iraq: ["baghdad", "erbil"],
  China: ["prc", "peoples republic of china", "beijing", "shanghai", "guangzhou", "shenzhen", "nanjing", "wuhan", "kunming", "chengdu", "hangzhou", "yangling"],
  Japan: ["tokyo", "osaka", "kyoto", "jica", "tsukuba"],
  India: ["new delhi", "delhi", "mumbai", "bangalore", "bengaluru", "hyderabad", "chennai", "kolkata", "icrisat"],
  Pakistan: ["islamabad", "karachi", "lahore"],
  Bangladesh: ["dhaka"],
  "Sri Lanka": ["colombo"],
  Nepal: ["kathmandu"],
  Thailand: ["bangkok"],
  Indonesia: ["jakarta", "bali"],
  Malaysia: ["kuala lumpur"],
  Philippines: ["manila", "los banos", "irri"],
  Germany: ["berlin", "bonn", "frankfurt", "munich", "hamburg", "giz"],
  France: ["paris", "montpellier", "lyon", "oie", "woah"],
  Belgium: ["brussels"],
  Switzerland: ["geneva", "bern", "zurich", "lausanne", "wto", "who"],
  Austria: ["vienna", "unido", "iaea"],
  Italy: ["rome", "milan", "fao", "ifad", "wfp", "bioversity"],
  Spain: ["madrid", "barcelona"],
  Portugal: ["lisbon"],
  Greece: ["athens"],
  Denmark: ["copenhagen"],
  Sweden: ["stockholm", "uppsala"],
  Norway: ["oslo"],
  Finland: ["helsinki"],
  Ireland: ["dublin"],
  Poland: ["warsaw"],
  Hungary: ["budapest"],
  Ukraine: ["kyiv", "kiev"],
  Canada: ["ottawa", "toronto", "montreal", "vancouver"],
  Mexico: ["mexico city", "cimmyt"],
  Brazil: ["brasilia", "sao paulo", "rio de janeiro", "embrapa"],
  Argentina: ["buenos aires"],
  Colombia: ["bogota", "cali"],
  Peru: ["lima"],
  Australia: ["canberra", "sydney", "melbourne", "brisbane", "perth"],
  "New Zealand": ["wellington", "auckland"],
  "Hong Kong": ["hongkong"],
  Singapore: ["singapore city"],
};

// Text that means travel inside Ethiopia; it is left off the map.
const DOMESTIC = new Set(["ethiopia", "addis ababa", "addis", "african union", "au", "uneca", "eca"]);

const ALL_PLACES = [...COUNTRIES, ...SMALL_COUNTRIES];
const exactIndex = new Map();
const phraseIndex = [];

const addKey = (key, place, { phrase = true } = {}) => {
  const normalized = normalizeDestination(key);
  if (!normalized) return;
  if (!exactIndex.has(normalized)) exactIndex.set(normalized, place);
  // Very short keys (country codes) only count when they are the whole text.
  if (phrase && normalized.length > 3) phraseIndex.push([normalized, place]);
};

ALL_PLACES.forEach((place) => {
  place.names.forEach((name) => addKey(name, place, { phrase: name.length > 3 }));
});

const placeByName = new Map(ALL_PLACES.map((place) => [place.name, place]));

Object.entries(ALIASES).forEach(([countryName, aliases]) => {
  const place = placeByName.get(countryName);
  if (!place) return;
  aliases.forEach((alias) => addKey(alias, place, { phrase: alias.length > 3 }));
});

// Longest first, so "South Sudan" wins over "Sudan" and "Nigeria" over "Niger".
phraseIndex.sort((first, second) => second[0].length - first[0].length);

const editDistance = (first, second) => {
  const previous = Array.from({ length: second.length + 1 }, (_, index) => index);

  for (let i = 1; i <= first.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;

    for (let j = 1; j <= second.length; j += 1) {
      const above = previous[j];
      previous[j] = Math.min(
        previous[j] + 1,
        previous[j - 1] + 1,
        diagonal + (first[i - 1] === second[j - 1] ? 0 : 1)
      );
      diagonal = above;
    }
  }

  return previous[second.length];
};

// Catches typos such as "Djiboi" or "Keniya". Only a single clear winner counts.
const closestPlace = (normalized) => {
  if (normalized.length < 5) return null;
  const allowed = normalized.length >= 6 ? 2 : 1;
  let best = null;
  let bestDistance = allowed + 1;
  let tied = false;

  exactIndex.forEach((place, key) => {
    if (key.length < 5 || Math.abs(key.length - normalized.length) > allowed) return;
    const distance = editDistance(normalized, key);

    if (distance < bestDistance) {
      best = place;
      bestDistance = distance;
      tied = false;
    } else if (distance === bestDistance && place !== best) {
      tied = true;
    }
  });

  return best && !tied ? best : null;
};

const cache = new Map();

/*
  Returns { places, domestic } for a destination text. places is empty when
  the text could not be matched to any country.
*/
export const resolveDestination = (value) => {
  const normalized = normalizeDestination(value);
  if (cache.has(normalized)) return cache.get(normalized);

  let result;

  if (!normalized) {
    result = { places: [], domestic: false };
  } else if (DOMESTIC.has(normalized)) {
    result = { places: [], domestic: true };
  } else if (exactIndex.has(normalized)) {
    const place = exactIndex.get(normalized);
    result = place.a2 === "ET"
      ? { places: [], domestic: true }
      : { places: [place], domestic: false };
  } else {
    let remaining = ` ${normalized} `;
    const found = [];

    phraseIndex.forEach(([key, place]) => {
      const needle = ` ${key} `;
      if (!remaining.includes(needle)) return;
      remaining = remaining.split(needle).join(" | ");
      if (!found.includes(place)) found.push(place);
    });

    if (found.length === 0) {
      const closest = closestPlace(normalized);
      if (closest) found.push(closest);
    }

    const places = found.filter((place) => place.a2 !== "ET");
    result = { places, domestic: places.length === 0 && found.length > 0 };
  }

  cache.set(normalized, result);
  return result;
};
