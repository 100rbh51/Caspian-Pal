// Emoji for pickers, in seven groups, each with a few plain words to search by. Only emoji from
// Emoji 13.1 or older, so they draw on older Android phones too.

const group = (key, label, icon, list) => ({
  key,
  label,
  icon,
  emojis: list.trim().split('\n').map((line) => {
    const [emoji, ...words] = line.trim().split(' ');
    return { emoji, words: words.join(' ') };
  })
});

export const EMOJI_CATEGORIES = [
  group('smileys', 'Smileys & Emotions', '😊', `
😀 grinning smile happy
😃 smile happy joy
😄 laugh smile happy
😁 grin beaming
😆 laughing haha
😅 sweat smile relief phew
😂 joy tears laugh lol
🤣 rolling laugh rofl
🙂 slight smile
🙃 upside down silly
😉 wink
😊 blush smile happy
😇 angel innocent halo
🥰 love hearts adore
😍 heart eyes love
🤩 star struck wow amazing
😘 kiss blow
😗 kiss
😋 yum tasty delicious
😛 tongue
😜 wink tongue crazy
🤪 zany crazy goofy
😝 tongue squint
🤗 hug hugging
🤭 giggle oops
🤫 shush quiet secret
🤔 thinking hmm
🤐 zip quiet
🤨 raised eyebrow doubt
😐 neutral meh
😑 expressionless blank
😶 speechless
😏 smirk
😒 unamused
🙄 eye roll
😬 grimace awkward
😌 relieved calm peaceful
😔 pensive sad
😪 sleepy
😴 sleeping tired zzz
😷 mask sick
🤒 fever sick ill
🤕 hurt injured
🤢 nauseated sick
🥵 hot heat sweating
🥶 cold freezing
🥴 woozy dizzy
😵 dizzy
🤯 mind blown exploding
🤠 cowboy
🥳 party celebrate birthday
😎 cool sunglasses
🤓 nerd geek
🧐 monocle curious
😕 confused
😟 worried
🙁 frown sad
😮 wow surprised
😯 hushed surprised
😲 astonished shocked
😳 flushed embarrassed
🥺 pleading puppy eyes please
😨 fearful scared
😰 anxious nervous
😢 cry sad tear
😭 sob crying
😱 scream scared shock
😞 disappointed
😓 downcast
😩 weary
😫 tired exhausted
🥱 yawn bored tired
😤 triumph huff
😡 angry mad
😠 angry
🤬 swearing cursing
😈 devil cheeky
💀 skull dead lol
🤡 clown
👻 ghost
👽 alien
🤖 robot
😺 cat smile
😻 cat heart eyes love
`),
  group('hearts', 'Hearts & Gestures', '❤️', `
❤️ red heart love
🧡 orange heart
💛 yellow heart
💚 green heart
💙 blue heart
💜 purple heart
🤎 brown heart
🖤 black heart
🤍 white heart
💔 broken heart
❣️ heart exclamation
💕 two hearts love
💞 revolving hearts
💓 beating heart
💗 growing heart
💖 sparkling heart
💘 heart arrow cupid
💝 heart ribbon gift
💟 heart decoration
💋 kiss lips
👍 thumbs up like yes ok
👎 thumbs down no dislike
👌 ok perfect
🤌 pinched fingers
✌️ peace victory
🤞 fingers crossed luck
🤟 love you hand
🤘 rock on horns
🤙 call me shaka
👋 wave hello hi bye
🤚 raised back hand
✋ raised hand stop high five
🖐️ hand fingers splayed
🖖 vulcan salute
👏 clap applause bravo
🙌 raised hands celebrate yay
👐 open hands
🤲 palms up
🙏 pray thanks please namaste
🤝 handshake deal
💪 muscle strong flex
👊 fist bump punch
✊ raised fist
🤛 left fist bump
🤜 right fist bump
👈 point left
👉 point right
👆 point up
👇 point down
☝️ index up
✍️ writing
💅 nails
👀 eyes look see
`),
  group('travel', 'Travel & Places', '✈️', `
✈️ airplane flight plane travel trip
🛫 departure takeoff flight
🛬 arrival landing flight
🚀 rocket
🚁 helicopter
🚂 steam train
🚆 train rail
🚄 high speed train bullet
🚇 metro subway
🚌 bus
🚐 minibus van
🚗 car road trip drive
🚕 taxi cab
🛺 auto rickshaw tuk tuk
🏍️ motorcycle bike ride
🛵 scooter
🚲 bicycle cycle bike
🛶 canoe kayak
⛵ sailboat sailing
🚤 speedboat
⛴️ ferry
🚢 ship cruise
⚓ anchor
🗺️ map world
🧭 compass
📍 pin location place
🧳 luggage suitcase packing
🎒 backpack bag
🎫 ticket
🛂 passport control
🏔️ snow mountain peak
⛰️ mountain hills
🗻 mount fuji
🏕️ camping
⛺ tent camp
🏖️ beach umbrella
🏝️ island
🏜️ desert
🌋 volcano
🏞️ national park valley
🌅 sunrise
🌄 sunrise mountains
🌇 sunset city
🌉 bridge night
🏙️ cityscape city
🏰 castle fort
🏯 japanese castle
🛕 hindu temple mandir
🕌 mosque
⛪ church
🕍 synagogue
🗼 tower
🗽 statue of liberty
🎡 ferris wheel
🎢 roller coaster
🏨 hotel stay
🏠 home house
⛽ fuel petrol
🚦 traffic light
🛣️ highway road
🛤️ railway track
🌐 globe
🌍 earth world africa europe
🌏 earth world asia
`),
  group('nature', 'Nature & Weather', '🌿', `
☀️ sun sunny
🌞 sun face
🌤️ sun small cloud
⛅ partly cloudy
🌥️ cloudy
☁️ cloud
🌦️ sun rain
🌧️ rain rainy monsoon
⛈️ thunderstorm storm
🌩️ lightning
🌨️ snow cloud
❄️ snowflake snow cold
☃️ snowman
🌬️ wind
💨 dash wind
🌪️ tornado
🌫️ fog mist
🌈 rainbow
☔ umbrella rain
⚡ zap lightning
🔥 fire hot lit
💧 droplet water
🌊 wave ocean sea
🌙 moon night crescent
🌕 full moon
⭐ star
🌟 glowing star
🌠 shooting star
☄️ comet
🌌 milky way galaxy night sky
🌱 seedling sprout
🌿 herb leaf
🍀 four leaf clover luck
🍃 leaves wind
🍂 fallen leaf autumn
🍁 maple leaf
🌲 evergreen tree forest
🌳 tree
🌴 palm tree
🌵 cactus
🌾 paddy rice field
🌻 sunflower
🌸 cherry blossom
🌺 hibiscus
🌹 rose
🌷 tulip
🌼 blossom
💐 bouquet flowers
🍄 mushroom
🐚 shell
🪨 rock stone
🐘 elephant
🐅 tiger
🦁 lion
🐒 monkey
🦚 peacock
🐪 camel
🐄 cow
🐎 horse
🐕 dog
🐈 cat
🦋 butterfly
🐝 bee
🐢 turtle
🐬 dolphin
🐳 whale
🐠 tropical fish
🦜 parrot
🐧 penguin
🦅 eagle
`),
  group('food', 'Food & Drink', '🍜', `
☕ coffee hot drink
🍵 tea chai
🧋 bubble tea boba
🥤 soft drink cup
🧃 juice box
🥛 milk
🍺 beer
🍻 cheers beers
🥂 cheers toast champagne
🍷 wine
🍹 tropical drink cocktail
🍸 cocktail
🥥 coconut
🍕 pizza
🍔 burger
🍟 fries
🌭 hot dog
🥪 sandwich
🌮 taco
🌯 burrito wrap roll
🥙 pita
🍜 noodles ramen maggi
🍝 pasta spaghetti
🍛 curry rice
🍚 rice
🍙 rice ball
🍣 sushi
🥟 dumpling momo
🍲 stew pot
🥘 pan paella
🥗 salad
🍳 egg breakfast
🥞 pancakes
🧇 waffle
🥐 croissant
🍞 bread
🧀 cheese
🍗 chicken leg
🍖 meat
🌶️ chilli spicy hot
🧄 garlic
🧅 onion
🥕 carrot
🌽 corn
🥭 mango
🍌 banana
🍉 watermelon
🍇 grapes
🍓 strawberry
🍍 pineapple
🍎 apple
🍊 orange
🍋 lemon
🍑 peach
🥝 kiwi
🍦 ice cream soft serve
🍨 ice cream
🍧 shaved ice
🍩 doughnut donut
🍪 cookie
🎂 birthday cake
🍰 cake slice
🧁 cupcake
🍫 chocolate
🍬 candy sweet
🍭 lollipop
🍯 honey
🍿 popcorn
`),
  group('activities', 'Activities & Celebration', '🎉', `
🎉 party popper celebrate tada
🎊 confetti
🎈 balloon
🎁 gift present
🎀 ribbon
🪔 diya lamp diwali
🎆 fireworks
🎇 sparkler
🧨 firecracker
🎄 christmas tree
🎃 pumpkin halloween
🏆 trophy win
🥇 gold medal first
🥈 silver medal second
🥉 bronze medal third
🏅 medal
⚽ football soccer
🏏 cricket
🏀 basketball
🏐 volleyball
🏈 american football
🎾 tennis
🏸 badminton
🏓 table tennis ping pong
🥊 boxing
🏊 swimming swim
🏄 surfing surf
🚣 rowing
🧗 climbing
🚴 cycling biking
🏃 running run
🚶 walking walk hike
🥾 hiking boot trek
⛷️ skiing ski
🏂 snowboard
🪂 parachute paragliding
🤿 diving snorkel
🎣 fishing
🧘 yoga meditation
💃 dance dancing
🕺 dancing
🎤 microphone sing karaoke
🎧 headphones music
🎵 music note
🎶 music notes song
🎸 guitar
🥁 drum
🎹 piano
🎬 movie film
🎮 video game
🎲 dice game
🧩 puzzle
♟️ chess
🎨 art palette paint
📸 camera flash photo
📷 camera photo
🎭 theatre drama
🎪 circus tent
🎯 bullseye target
`),
  group('symbols', 'Symbols', '✨', `
✨ sparkles magic
💯 hundred perfect
✅ check yes done
✔️ check mark tick
❌ cross no wrong
⭕ circle
❗ exclamation
❓ question
‼️ double exclamation
⁉️ exclamation question
⚠️ warning careful
🚫 prohibited no
⛔ no entry
💤 sleep zzz
💬 speech bubble chat
💭 thought bubble
💢 anger
💥 boom collision
💫 dizzy star
🕉️ om
☮️ peace
☯️ yin yang
♻️ recycle
🔱 trident
📌 pushpin
📎 paperclip
🔔 bell
➡️ right arrow
⬅️ left arrow
⬆️ up arrow
⬇️ down arrow
🔁 repeat
🔄 refresh
➕ plus
➖ minus
🆗 ok
🆒 cool
🆕 new
🆓 free
🔝 top
🔜 soon
🔴 red circle
🟠 orange circle
🟡 yellow circle
🟢 green circle
🔵 blue circle
🟣 purple circle
⚫ black circle
⚪ white circle
🔶 orange diamond
🔷 blue diamond
💰 money bag
📢 loudspeaker announcement
📣 megaphone
⏰ alarm clock
⌛ hourglass time
📅 calendar date
🔒 lock
🔑 key
💡 idea bulb
🏁 finish flag
🚩 red flag
🇮🇳 india flag
`)
];

const normalize = (value) => String(value || '').toLowerCase().replace(/&/g, ' ').replace(/\s+/g, ' ').trim();

const INDEX = EMOJI_CATEGORIES.flatMap((category) => category.emojis.map((item) => ({
  ...item,
  own: ` ${normalize(item.words)}`,
  group: ` ${normalize(category.label)}`
})));

const matchesAll = (haystack, words) => words.every((word) => haystack.includes(` ${word}`));

/**
 * Emoji for the words typed: each typed word must start one of the emoji's words. Emoji whose own
 * words match come first, then the rest of a group whose name matches ("food"). A pasted emoji
 * finds itself. Each emoji once.
 */
export function searchEmoji(query, limit = 96) {
  const text = String(query || '').trim();
  if (!text) return [];
  const words = normalize(text).split(' ').filter(Boolean);
  const exact = INDEX.filter((item) => item.emoji === text);
  const own = words.length ? INDEX.filter((item) => matchesAll(item.own, words)) : [];
  const byGroup = words.length ? INDEX.filter((item) => matchesAll(`${item.own}${item.group}`, words)) : [];
  const seen = new Set();
  return [...exact, ...own, ...byGroup].filter((item) => !seen.has(item.emoji) && seen.add(item.emoji)).slice(0, limit);
}
