// The Terms of Service, Privacy Policy and Other legal (community guidelines, creator terms, data
// retention, open-source notices), shown inside the app by LegalReaderScreen.
// Each section has blocks: a string is a paragraph, { list: [...] } is a bulleted list.
// Keep these in step with how the app really works (ID checks, live location, deletion), and change
// LEGAL_UPDATED whenever the wording changes.

export const LEGAL_UPDATED = '27 December 2026';

const TERMS = {
  id: 'terms',
  title: 'Terms of Service',
  noun: 'these terms',
  intro: 'These terms are the agreement between you and Caspian Pal for using the app and caspianpal.me. Please read them together with our Privacy Policy, which explains how we look after your information.',
  summary: [
    'You must be 18 or older, and your profile must be the real you.',
    'You own what you post. You let us show it to the people your settings allow.',
    'Hosting or joining a trip needs a verified government ID. Trips are plans between travellers; we are not a travel agent.',
    'Reels can earn Caspian Coins from verified net revenue. The creator terms explain how.',
    'Harassment, hate, scams and anything that puts people at risk are removed, and can end an account.'
  ],
  sections: [
    {
      id: 'about',
      heading: 'What Caspian Pal is',
      blocks: [
        'Caspian Pal is a social app for people who travel in India. You can share posts, Reels and stories, follow and message other travellers, join communities, and plan trips with companions.',
        'By creating an account or using Caspian Pal, you agree to these terms. If you don’t agree, please don’t use the app.'
      ]
    },
    {
      id: 'eligibility',
      heading: 'Who can use Caspian Pal',
      blocks: [
        'You can use Caspian Pal if:',
        {
          list: [
            'you are at least 18 years old;',
            'you use your own identity, with one personal account per person;',
            'we haven’t removed you from Caspian Pal before, unless we have told you that you can come back;',
            'the laws that apply to you allow you to use the app.'
          ]
        }
      ]
    },
    {
      id: 'account',
      heading: 'Your account',
      blocks: [
        'You sign in with Google or with your email address. Keep your sign-in secure and don’t share your account. You are responsible for what happens on it.',
        'Keep your profile honest: your name, photo, home city and travel details should be about you. If you think someone else has used your account, contact us straight away.'
      ]
    },
    {
      id: 'government-id',
      heading: 'Government ID checks',
      blocks: [
        'To host a trip or join one, you need a verified government ID. The ID must be your own, you must be 18 or older, and one ID can verify only one account.',
        'Your phone checks the photos first. Our safety team then reviews every request, usually within 24 hours, before an ID is verified.',
        'Our review team may approve or reject a check, or remove a verification later, for example if the photos are unclear, the details don’t match, or the ID is already used on another account.',
        'A Verified badge means an ID was checked. It is not a promise about how anyone will behave, so keep using your own judgement and the safety tools.',
        'How we protect your ID is explained in the Privacy Policy.'
      ]
    },
    {
      id: 'trips',
      heading: 'Trips and travelling together',
      blocks: [
        {
          list: [
            'Hosts set the plan: destination, dates, route, budget and who can join. Hosts accept or decline requests and manage the group.',
            'Caspian Pal is not a travel agent, tour operator or transport company. We don’t sell trips, take bookings or handle payments between travellers.',
            'Cost estimates, splits and expense records in a trip are agreements between its members. Settle them fairly and on time.',
            'You decide whether a trip is right for you. Check the plan, the people and any permits you need, and follow the local laws and rules wherever you go.',
            'If your plans change, tell your group early and leave the trip in the app.'
          ]
        }
      ]
    },
    {
      id: 'money',
      heading: 'Fees, sponsored cards and partner links',
      blocks: [
        'Caspian Pal only takes a fee on a trip when the trip’s cost breakdown shows one. The breakdown shows the host’s share, Caspian Pal’s fee and the total per traveller before you ask to join.',
        'We may show a few cards marked Sponsored between Reels and between trips in the Trips tab. They never appear in messages, group chats, navigation or ID checks, we don’t use your activity to choose them, and you can hide any of them. Before sponsored cards first appear, we’ll tell you in the app.',
        'Trip pages can list stays, rentals or trip insurance marked Partner. Partners are added by our team, and we may earn a commission when you book with them. The booking is between you and the partner, so check their terms before you pay.'
      ]
    },
    {
      id: 'safety',
      heading: 'Your safety',
      blocks: [
        'Meet new companions in a public place first, keep plans in the trip chat, and tell someone you trust where you are going. Add an emergency contact and turn on Safety check-in.',
        'Caspian Pal is not an emergency service. In an emergency, call 112.',
        'Live location sharing works only while Caspian Pal is open on your phone and has a network connection. Treat it as a help, not a guarantee.'
      ]
    },
    {
      id: 'content',
      heading: 'Your content',
      blocks: [
        'You own the photos, videos, Reels, stories, comments, messages and trip plans you create.',
        'So that we can run Caspian Pal, you give us a non-exclusive, royalty-free, worldwide licence to host, store, copy, resize, show and share your content inside Caspian Pal, to the people your settings allow. This licence ends when you delete the content or your account, apart from copies the law requires us to keep.',
        'Only post what you have the right to share. If your content shows other people, ask them first, especially in photos and videos.'
      ]
    },
    {
      id: 'creator-earnings',
      heading: 'Creator monetization & Caspian Coins',
      blocks: [
        'Reels must be between 15 seconds and 3 minutes long. 1 view = minimum 10 seconds watched, strictly 1 per account, and your own views don’t count.',
        'When a Reel generates verified net revenue, you receive 35% of it as Caspian Coins (1 Coin = ₹1). ' + 'Example: If your video generates ₹10 in net earnings (after streaming/gateway costs), you receive ₹3.50 (3.50 Caspian Coins). Likes, comments, and shares do not generate payouts. If net ad revenue is ₹0, 0 Coins are credited.',
        'Earnings accumulate as Caspian Coins for the first 6 months and unlock for direct bank/UPI withdrawal starting in Month 7 (minimum ₹500 balance + Govt ID verified).',
        'No Reel earns revenue yet, so every balance is 0 Coins. The full Creator monetization & Caspian Coins terms, including taxes and what happens to Coins when an account closes, are in Other legal.'
      ]
    },
    {
      id: 'rules',
      heading: 'Community rules',
      blocks: [
        'These rules apply to profiles, posts, Reels, stories, comments, messages, communities and trips. Don’t use Caspian Pal to:',
        {
          list: [
            'harass, threaten, bully or stalk anyone, or send unwanted sexual messages;',
            'post hate, or attack people for their religion, caste, gender, sexuality, disability or where they come from;',
            'share nudity or sexual content, or anything that sexualises or endangers children;',
            'scam people, ask for money under false pretences, or advertise trips that aren’t real;',
            'pretend to be someone else, or create fake or duplicate accounts;',
            'promote violence, self-harm, illegal drugs or other illegal activity;',
            'spam people, or send bulk or automated messages, follows or requests;',
            'collect other people’s data, or try to break, overload or get around the app’s security.'
          ]
        },
        'The full Community & travel safety guidelines are in Settings and privacy, under More, then Additional resources.'
      ]
    },
    {
      id: 'reports',
      heading: 'Reports and enforcement',
      blocks: [
        'You can report profiles, posts, Reels, comments, trips and communities from their menus. For anything else, such as a message, use Report a problem in Help & safety. Reports are private: the person you report isn’t told who reported them, and our team reviews every report.',
        'If something breaks these terms, we may remove it, limit features, give a warning, or suspend or remove the account. When someone’s safety is at risk, we may act straight away and contact the authorities.',
        'If you think we got a decision wrong, write to us from Help & safety and we will look at it again.'
      ]
    },
    {
      id: 'messages',
      heading: 'Messages',
      blocks: [
        'Direct messages and trip chats are for the people in them. We don’t read them, except messages someone reports to us or where the law requires it.'
      ]
    },
    {
      id: 'service',
      heading: 'Changes to the app',
      blocks: [
        'We keep improving Caspian Pal, so features can change, move or stop. The app may sometimes be unavailable for maintenance or for reasons outside our control. We try to tell you in advance about changes that matter to you.'
      ]
    },
    {
      id: 'ending',
      heading: 'Leaving Caspian Pal',
      blocks: [
        'You can deactivate or delete your account at any time in Settings and privacy → Account → Deactivate or delete. A deactivated account is hidden until you sign in again. A deleted account is hidden at once and permanently removed 45 days later, with your profile, posts, Reels, messages, the trips you host and your uploaded files. Sign in before then to keep it. You can download your data first.',
        'We may suspend or close an account that breaks these terms, puts people at risk, or that the law requires us to close.'
      ]
    },
    {
      id: 'liability',
      heading: 'Responsibility and liability',
      blocks: [
        'We work hard to keep Caspian Pal safe and working, but we provide it as it is. Members are responsible for what they post and for how they behave, in the app and on trips.',
        'As far as the law allows, Caspian Pal is not liable for the conduct of members, for losses during trips, or for indirect losses. Nothing in these terms takes away rights that the law gives you and that can’t be excluded.'
      ]
    },
    {
      id: 'changes',
      heading: 'Changes to these terms',
      blocks: [
        'If we change these terms, we update the date at the top. For important changes, we tell you in the app before they apply. If you keep using Caspian Pal after that, the new terms apply.'
      ]
    },
    {
      id: 'law',
      heading: 'Law and disputes',
      blocks: [
        'These terms are governed by the laws of India. If you have a problem with us, please contact us first so we can try to put it right together.'
      ]
    }
  ]
};

const PRIVACY = {
  id: 'privacy',
  title: 'Privacy Policy',
  noun: 'this policy',
  intro: 'This policy explains what information Caspian Pal collects, why we need it, who can see it, and the choices you have. It covers the app and caspianpal.me.',
  summary: [
    'We don’t sell your data, and we don’t use ad trackers.',
    'The ID number you type is never sent in full, and your phone blacks it out on card photos before they upload. We keep a one-way fingerprint and its last 4 characters.',
    'Live location is off until you turn it on, and only your trip group sees it.',
    'You can download your data or delete your account at any time.'
  ],
  sections: [
    {
      id: 'collect',
      heading: 'What we collect',
      blocks: [
        'Information you give us:',
        {
          list: [
            'Account details: the email address from your sign-in, your name, username, profile photo, bio, home city, website and interests.',
            'Travel preferences: your pace, budget, trip types, how you like to travel and places you’ve visited.',
            'What you create: posts, Reels, stories, comments, likes, saves, collections, messages, communities, trip plans, trip cover photos, trip chats, expense records and an optional UPI ID.',
            'Trips you host: your full name, an optional contact number, and the name, relation and gender of anyone travelling with you. Accepted companions can see them; other members see only how many are coming with you and their genders.',
            'Government ID check: the ID type, the name and date of birth on it, the last 4 characters of the number, a one-way fingerprint of the number, and photos of the ID and a selfie.',
            'Safety details: your emergency contact’s name and phone number, your safety check-in setting, reports you send and messages to our support team.',
            'Creator earnings: your Caspian Coins balance and Coin history, your withdrawals, and the payout details you save: a UPI ID, or a bank account’s full number, IFSC and the name on it. The full account number is stored encrypted; the app shows only its last 4 digits.'
          ]
        },
        'Information we collect when you use the app:',
        {
          list: [
            'Your live location, only while you share it on a trip.',
            'Which Reels you watched for 10 seconds or more, so each account counts as one view. Creators see only the count, never who watched.',
            'A notification token for each phone you sign in on, so we can send the notifications you allow.',
            'How long you use the app each day, shown to you in Your activity and used for the daily reminder you set.',
            'Standard server logs, such as IP address, time and the request made, kept to secure the service and fix problems.'
          ]
        },
        'We don’t use advertising trackers or third-party analytics.'
      ]
    },
    {
      id: 'use',
      heading: 'How we use it',
      blocks: [
        {
          list: [
            'To run Caspian Pal: your profile, feed, messages, trips and notifications.',
            'To show your content to the people your settings allow.',
            'To suggest trips and travellers. Explore and Connect use your interests, travel preferences, home city and who you follow. You can turn this off with Personalise my suggestions in Travel preferences.',
            'To keep people safe: ID checks, reviewing reports, and stopping spam and abuse.',
            'To pay creators: counting qualified views, crediting Caspian Coins and sending the withdrawals you ask for.',
            'To answer you when you contact our team.',
            'To meet our legal obligations.'
          ]
        },
        'We don’t sell or rent your personal data, and we don’t use it for advertising.'
      ]
    },
    {
      id: 'government-id',
      heading: 'Your government ID',
      blocks: [
        'Hosting or joining a trip needs a verified ID. We designed the check to keep as little as possible:',
        {
          list: [
            'The number you type is never sent in full. Your phone turns it into a one-way fingerprint (a hash).',
            'Before a card photo is uploaded, your phone blacks out the ID number on it, leaving the last 4 characters. If it can’t find the number, you cover it yourself, and you check each photo before sending it. QR codes and barcodes are not found automatically: cover them too. Photos sent before 27 December 2026, or from an older version of the app, were not covered.',
            'Our server locks that fingerprint again with a secret key kept in a secure vault, making it a salted, keyed hash. It can’t be turned back into your number, and we use it only to make sure one ID verifies only one account.',
            'We keep only the last 4 characters of the number, so you and our review team can tell which ID you used. We never store your Aadhaar number, or any other ID number, in plain form.',
            'Before anything is sent, your phone checks the photos itself: it looks for one clear face in a live selfie, reads the text on the ID and compares it with the type, number and name you typed. The text it reads stays on your phone. Only the results go with your request: which checks passed, how many faces it found and how sure it was.',
            'Our safety team reviews every request before it is verified, usually within 24 hours. The team sees the photos and your phone’s results.',
            'The ID photos and selfie go into a private, encrypted storage folder that belongs to your account. Only the Caspian Pal review team can open them, through links that expire after 5 minutes.',
            'Other members never see your ID. They only see the Verified badge.',
            'Every decision (approve, reject or remove) is logged.',
            'Your ID details and photos are kept while your verification is in use and are deleted when you delete your account. To remove your verification sooner, contact us. Without it, you can’t host or join trips.'
          ]
        }
      ]
    },
    {
      id: 'location',
      heading: 'Location',
      blocks: [
        {
          list: [
            'Live location is off by default. You can share it only on a trip you host or have joined, and only when you turn it on.',
            'Only the host and members of that trip can see it. It never appears on your profile or to anyone else.',
            'Sharing works while Caspian Pal is open. It stops when you turn it off, leave the trip or the trip is completed, and your last location is then cleared. We don’t keep a history of where you have been.',
            'Caspian Pal doesn’t track your location in the background.',
            'Maps are drawn from OpenStreetMap data with tiles from OpenFreeMap (or OpenStreetMap’s own tiles if your device cannot draw them), so your phone contacts those servers when you view a map, search for a place, or open a place that isn’t in the app’s own list of places (to find it on the map). While you type a stop for a trip, or a place in the From filter on Trips, what you have typed is also sent to two place search services, Open-Meteo and Photon, to suggest places. The same happens when a place you open isn’t found on the map.',
            ...(import.meta.env?.VITE_GOOGLE_MAPS_API_KEY ? ['Route maps and stop search use Google Maps Platform, so what you type there and the places on those maps are sent to Google.'] : []),
            'Directions send your current position, or the trip’s start, and the destination to a public routing service (OSRM, with OpenStreetMap data) to work out the way. Caspian Pal doesn’t store that position. Maps and directions stay inside the app. The trip status message you can share includes a map link to your last shared location, so the person you send it to can find you.',
            'Your home city is only what you type in your profile.',
            'When you send a message through the contact form on our website, your name, email address, topic and message are saved so we can reply.',
            'The photos of places across India on our website load from Wikimedia Commons, so your browser contacts Wikimedia’s servers while they change.'
          ]
        }
      ]
    },
    {
      id: 'visibility',
      heading: 'Who can see what',
      blocks: [
        {
          list: [
            'Your name, username and profile photo can always be seen, so people can find you. That includes anyone who opens a link to your profile (caspianpal.me/@username), even without an account.',
            'With a public account, anyone on Caspian Pal can see your profile, posts and Reels. With a private account, only followers you approve can.',
            'Stories follow your story settings, including Close Friends and Hide your story from.',
            'Trips you host appear in the Trips tab with their plan, dates, budget and cover photo (yours if you add one, otherwise a photo of the place). When you ask to join a trip, its host sees your profile. Trip members see each other and the trip chat.',
            'An upcoming trip by a verified host can appear on our website, where anyone can see it without an account: its title, place and start city, dates, budget per person, seats, cover photo, and the host’s first name and Verified badge. Girls Only trips and trips limited to trusted companions are not listed.',
            'A trip link (caspianpal.me/t/ and a trip code) works for a trip listed on the website, and for any other trip only after its host or a companion shares it. Then anyone with the link, even without an account, can see the trip’s title, place and start city, dates, budget per person, seats left, cover photo, and the host’s first name and Verified badge, until the trip stops taking companions.',
            'When you ask to join a trip, its host also sees whether your government ID is verified, how many trips you have completed, your average companion rating and how many ratings it comes from, and people you have both finished trips with.',
            'If you add a UPI ID, it is shown only to a trip member who owes you money on that trip, so their UPI app can pay you. Payments happen between your banks: Caspian Pal never receives, holds or sees the money, and “received” means the person paid said so.',
            'Messages are seen only by the people in the chat.',
            'Communities are seen only by their members. If a community’s admin makes it public, anyone on Caspian Pal can see its name, description, photo and member count and join it. Its chat stays members only.',
            'Your emergency contact is seen only by you. Your ID is seen only by our review team.',
            'Your Coins, payout details and withdrawals are seen only by you and the Caspian Pal team that sends withdrawals. Only that team can read a full bank account number, to send a withdrawal you asked for.'
          ]
        }
      ]
    },
    {
      id: 'sharing',
      heading: 'Who we share it with',
      blocks: [
        {
          list: [
            'Service providers that host our database, file storage and servers, and the notification service built into your phone. They handle data only to run Caspian Pal for us.',
            'Authorities, when the law requires it or when it is needed to protect someone from serious harm.',
            'Businesses whose links you open: when you open a partner or sponsored link, that business sees the visit and any referral code in the link. We don’t send them your name, contact details or trips.',
            'Anyone else only with your permission, for example when you share a post or a link yourself.'
          ]
        },
        'We never sell your data.'
      ]
    },
    {
      id: 'security',
      heading: 'How we protect it',
      blocks: [
        {
          list: [
            'Everything travels over encrypted connections (HTTPS) and is encrypted where it is stored.',
            'Access rules on our database let each member reach only what they are allowed to see.',
            'ID photos sit in a private storage area that only the review team can open.',
            'When you plan a trip for other people, we keep each co-traveller’s name, date of birth, relation and gender, and your own date of birth and home city. An adult’s government ID (number blacked out on your device) or a child’s birth certificate or school ID is seen only by you and our review team, and is deleted once it has been checked. Other members never see these documents or ages.',
            'Messages are stored on our servers so they sync across your phones. They are protected in transit and at rest, but they are not end-to-end encrypted.'
          ]
        },
        'No system is perfect. If we learn of a breach that affects you, we will tell you and the authorities as the law requires.'
      ]
    },
    {
      id: 'device',
      heading: 'Kept only on your phone',
      blocks: [
        'Some choices stay on your phone and are never sent to us: your theme, chat wallpapers and their photos, Reel drafts, and some sound and data saver settings. Clearing the app’s data or uninstalling it removes them.'
      ]
    },
    {
      id: 'retention',
      heading: 'How long we keep it',
      blocks: [
        {
          list: [
            'We keep your information while your account is open.',
            'When you delete something you posted, it is removed from Caspian Pal.',
            'A deactivated account is hidden from everyone and kept until you sign in again.',
            'When you delete your account, it is hidden at once and permanently removed 45 days later: your profile, posts, Reels, messages, the trips you host and all your uploaded files, including ID photos. Sign in before then to keep it.',
            'Your Coin history, withdrawals and payout details are deleted with your account. Coins not yet withdrawn are cancelled.',
            'We may keep limited records for longer when the law requires it, or to deal with a safety report or a legal claim.'
          ]
        }
      ]
    },
    {
      id: 'rights',
      heading: 'Your choices and rights',
      blocks: [
        {
          list: [
            'See and download your data in Settings and privacy → Account → Download your data.',
            'Correct it by editing your profile and travel preferences at any time.',
            'Choose who sees you with a private account, story settings, Close Friends, mute, block and restrict.',
            'Choose your notifications and suggestions in Settings and privacy and in Travel preferences.',
            'Deactivate or delete your account in Settings and privacy → Account → Deactivate or delete.'
          ]
        },
        'Under India’s Digital Personal Data Protection Act, 2023, you can also ask us to access, correct or erase your data, and raise a grievance with us. Write to us and we will help.'
      ]
    },
    {
      id: 'grievance',
      heading: 'Grievance Officer (India IT Rules)',
      blocks: [
        'For complaints about content, conduct, your data or your account under India’s IT Rules, contact our Grievance Officer.',
        {
          list: [
            'Name: Saurabh Pal',
            'Email: support@caspianpal.me',
            'Address: Ghaziabad, Uttar Pradesh, India',
            'Response timeline: Acknowledged within 24 hours and resolved within 15 days'
          ]
        }
      ]
    },
    {
      id: 'children',
      heading: 'Children',
      blocks: [
        'Caspian Pal is only for people aged 18 and over. If we learn that an account belongs to someone younger, we remove it. A parent or guardian planning a family trip can list a child aged 1 to 17 as a co-traveller; the child gets no account. We have zero tolerance for content that sexualises or endangers children, and we report it to the authorities.'
      ]
    },
    {
      id: 'changes',
      heading: 'Changes to this policy',
      blocks: [
        'When we update this policy, we change the date at the top. For important changes, we tell you in the app first.'
      ]
    }
  ]
};

const GUIDELINES = {
  id: 'guidelines',
  title: 'Community & travel safety guidelines',
  noun: 'these guidelines',
  intro: 'Caspian Pal works because travellers trust each other. These guidelines apply to profiles, posts, Reels, stories, chats, communities and trips.',
  summary: [
    'Be real, be kind, and keep plans clear.',
    'Meet new companions in public first and keep plans in the trip chat.',
    'Report anything that feels wrong. In danger, call 112.'
  ],
  sections: [
    {
      id: 'companion',
      heading: 'Be a good travel companion',
      blocks: ['Be honest in your profile and trip plans, show up when you say you will, and split costs the way you agreed.']
    },
    {
      id: 'respect',
      heading: 'Respect everyone',
      blocks: ['No harassment, threats, hate or unwanted advances, in chats or on trips. Respect people’s boundaries, cultures and beliefs. Ask before you share someone’s photo.']
    },
    {
      id: 'real',
      heading: 'Be yourself',
      blocks: ['Don’t pretend to be someone else, and only post photos and Reels you have the right to share.']
    },
    {
      id: 'meet',
      heading: 'Meet and travel safely',
      blocks: [
        {
          list: [
            'Meet new companions at a café, bus stand or hostel lobby before the trip. Never share your home address in chat.',
            'Prefer verified travellers. Hosting or joining a trip needs a government ID check.',
            'Keep payments, pickup points and changes in the trip chat so everyone sees them.',
            'Add an emergency contact and turn on Safety check-in in Settings and privacy → Safety.',
            'Share your live location only with your trip, and only when you choose.'
          ]
        }
      ]
    },
    {
      id: 'children',
      heading: 'Protect children',
      blocks: ['Caspian Pal is for adults. We never allow content that sexualises or endangers minors, and we report it to the authorities.']
    },
    {
      id: 'report',
      heading: 'Report what feels wrong',
      blocks: ['Open the profile, post, Reel or trip and tap Report. Our team reviews every report, and you can follow yours in Settings and privacy → Safety → Report history. If something feels wrong on a trip, leave, block the person and report them. In danger, call 112.']
    },
    {
      id: 'enforcement',
      heading: 'When someone breaks them',
      blocks: ['We may remove content, limit features, or suspend or close an account. Serious threats to someone’s safety may be reported to the authorities.']
    }
  ]
};

const RETENTION = {
  id: 'retention',
  title: 'Data retention',
  noun: 'data retention',
  intro: 'How long Caspian Pal keeps your information, and what happens when you deactivate or delete your account.',
  summary: [
    'Your data is kept while your account is open.',
    'Deactivating hides your account until you sign in again.',
    'Deleting hides it at once and removes it for good 45 days later.'
  ],
  sections: [
    {
      id: 'open',
      heading: 'While your account is open',
      blocks: [
        {
          list: [
            'Your profile, posts, Reels, comments and messages stay until you delete them.',
            'Stories show for 24 hours, then stay in your archive, which only you can see.',
            'Trips you host stay until you delete them or your account.'
          ]
        }
      ]
    },
    {
      id: 'deactivate',
      heading: 'If you deactivate',
      blocks: ['Your profile, posts, Reels, stories and comments are hidden from everyone, and so are the trips you host, except from their members. People see “Deactivated account” in their lists and chats. Nothing is deleted: sign in again and everything comes back.']
    },
    {
      id: 'delete',
      heading: 'If you delete your account',
      blocks: [
        {
          list: [
            'It is hidden straight away and shows as “Deleted account”.',
            'It is permanently deleted 45 days after you ask. Sign in before then and choose Cancel deletion to keep it.',
            'Then we delete your profile, posts, Reels, stories, comments, likes, follows, messages, the trips you host, your trip memberships, saved items, ID check and settings. Messages you sent are removed for the people you chatted with too.',
            'Photos, videos and ID photos you uploaded are removed from storage after the account itself.'
          ]
        }
      ]
    },
    {
      id: 'id-check',
      heading: 'Your ID check',
      blocks: ['We keep the last 4 characters of your ID number, a locked one-way fingerprint of it so one ID can verify only one account, the name and date of birth on it, and the photos or document you sent. They are kept while your verification is in use and deleted with your account.']
    },
    {
      id: 'earnings',
      heading: 'Creator earnings',
      blocks: ['Your Coins balance, Coin history, withdrawals and payout details are kept while your account is open and deleted with it; Coins not yet withdrawn are cancelled. That you watched a Reel for 10 seconds is kept while the Reel and your account exist, so your view counts only once, even after you clear your watch history.']
    },
    {
      id: 'location',
      heading: 'Live location',
      blocks: ['Only your latest point is kept, and only while you share it with a trip. It is cleared when you stop sharing, leave the trip or the trip is completed.']
    },
    {
      id: 'device',
      heading: 'On your phone only',
      blocks: ['Your theme, chat wallpapers, Reel drafts and some sound and data saver settings never leave your phone. Clearing the app’s data or uninstalling it removes them.']
    },
    {
      id: 'records',
      heading: 'Records we keep',
      blocks: ['After an account is deleted, we keep a note that it was deleted, with no name, content or contact details, so we can confirm its files were cleared. We may keep limited records for longer when the law requires it, or to deal with a safety report or a legal claim.']
    },
    {
      id: 'copy',
      heading: 'Get a copy first',
      blocks: ['Settings and privacy → Account → Download your data gives you a file with your profile, trips, posts and messages, made on your phone.']
    }
  ]
};

const CREATOR_TERMS = {
  id: 'creator-terms',
  title: 'Creator monetization & Caspian Coins terms',
  noun: 'these terms',
  intro: 'How Reels earn Caspian Coins, how views are counted and how withdrawals work. They are part of our Terms of Service.',
  summary: [
    'Reels must be 15 seconds to 3 minutes long. 1 view = minimum 10 seconds watched, strictly 1 per account.',
    'You get 35% of a Reel’s verified net revenue as Caspian Coins. 1 Coin = ₹1.',
    'Coins unlock for withdrawal from Month 7, with at least ₹500 and a verified government ID.',
    'Today no Reel earns revenue yet, so every balance is 0 Coins.'
  ],
  sections: [
    {
      id: 'today',
      heading: 'Where earnings stand today',
      blocks: [
        'Reels don’t generate net revenue yet, so every balance is 0 Coins. These terms explain how earnings work once revenue starts. Before Reels start earning or these rules change, we update these terms and tell you in the app.'
      ]
    },
    {
      id: 'eligible',
      heading: 'Which Reels can earn',
      blocks: [
        {
          list: [
            'Reels must be between 15 seconds and 3 minutes long. The app won’t post a Reel outside that range, and only Reels of that length earn.',
            'The Reel must be yours: you filmed it or have the right to share it, including its sound.',
            'It must follow our Terms of Service and Community & travel safety guidelines. A Reel removed for breaking them earns nothing from then on.'
          ]
        }
      ]
    },
    {
      id: 'views',
      heading: 'How views are counted',
      blocks: [
        {
          list: [
            '1 view = minimum 10 seconds watched, strictly 1 per account.',
            'Your own views of your Reels don’t count.',
            'Clearing your watch history doesn’t let a view count again.',
            'We may leave out views that look automated, bought or fake.'
          ]
        },
        'Views decide how many people saw a Reel. They are not paid on their own: Coins come only from net revenue.'
      ]
    },
    {
      id: 'share',
      heading: 'Your share',
      blocks: [
        'You receive 35% of the verified net revenue a Reel generates, as Caspian Coins, rounded to the paisa. Net revenue is what a Reel earns after the costs of streaming it and payment gateway fees.',
        'Example: If your video generates ₹10 in net earnings (after streaming/gateway costs), you receive ₹3.50 (3.50 Caspian Coins). Likes, comments, and shares do not generate payouts. If net ad revenue is ₹0, 0 Coins are credited.',
        'Every credit is listed in Coin history in Creator studio & earnings, including credits of 0 Coins.'
      ]
    },
    {
      id: 'coins',
      heading: 'Caspian Coins',
      blocks: [
        '1 Coin = ₹1. Coins are a record of what you have earned on Caspian Pal. They are not money, a deposit or a payment instrument, and they can’t be bought, sold, given to someone else or spent in the app.'
      ]
    },
    {
      id: 'withdrawals',
      heading: 'Withdrawals',
      blocks: [
        'Earnings accumulate as Caspian Coins for the first 6 months and unlock for direct bank/UPI withdrawal starting in Month 7 (minimum ₹500 balance + Govt ID verified).',
        {
          list: [
            'The 6 months (180 days) start with your first Reel of 15 seconds to 3 minutes.',
            'You need at least 500 Coins, a verified government ID and a saved UPI ID or bank account. The app checks all four itself.',
            'A withdrawal sends your whole balance, one withdrawal at a time. It goes to your UPI ID when you have one, otherwise to your bank account.',
            'For a bank account you add its full number, its IFSC and the name on the account. The number is stored encrypted, the app shows only its last 4 digits, and only our payouts team can read it to send your withdrawal.',
            'Changing payout details asks you to verify it’s you, and they can’t change while a withdrawal is in progress.',
            'If a withdrawal can’t be sent, its Coins go back to your balance.'
          ]
        }
      ]
    },
    {
      id: 'tax',
      heading: 'Taxes',
      blocks: [
        'Earnings may be taxable. We may ask for your PAN or other details the law requires, and deduct tax where the law says we must. You are responsible for any tax you owe on your earnings.'
      ]
    },
    {
      id: 'ending',
      heading: 'Fraud, changes and closing your account',
      blocks: [
        {
          list: [
            'We may hold, reverse or cancel Coins that came from fake views, spam, content you had no right to post or anything else that breaks our terms.',
            'Coins that haven’t been withdrawn are cancelled when your account is deleted. Withdraw first if you can.',
            'We may change these rules. Changes apply from the date they take effect, never to Coins already credited, and we tell you in the app before they apply.'
          ]
        }
      ]
    }
  ]
};

const OPEN_SOURCE = {
  id: 'open-source',
  title: 'Open-source notices',
  noun: 'these notices',
  intro: 'Caspian Pal is built with open-source software and open map data. Each is used under its own licence, listed here. The full licence texts, with their copyright notices, come with each project.',
  summary: [],
  sections: [
    {
      id: 'software',
      heading: 'Software in the app',
      blocks: [
        {
          list: [
            'React and React DOM: MIT License',
            'Capacitor, with its App, Browser, Geolocation, Local Notifications, Push Notifications and Share plugins: MIT License',
            'Supabase JavaScript client: MIT License',
            'Leaflet, for trip maps: BSD 2-Clause License',
            'Tesseract.js and its English language data, which read the text on an ID photo on your phone: Apache License 2.0',
            'MediaPipe Tasks Vision and its BlazeFace model, which find the face in a selfie on your phone: Apache License 2.0',
            'Lucide icons: ISC License',
            'qrcode, for profile QR codes: MIT License',
            'Tailwind CSS and Vite, used to build the app: MIT License',
            'Firebase Cloud Messaging, for push notifications on Android: Apache License 2.0'
          ]
        }
      ]
    },
    {
      id: 'maps',
      heading: 'Maps and places',
      blocks: [
        {
          list: [
            'Map data © OpenStreetMap contributors, under the Open Database Licence (ODbL). Map tiles by OpenFreeMap, © OpenMapTiles, drawn with MapLibre (BSD 3-Clause License).',
            'Place search uses Nominatim and Photon, with OpenStreetMap data, and Open-Meteo, with GeoNames data (CC BY 4.0).',
            'Directions use OSRM (BSD 2-Clause License), with OpenStreetMap data.'
          ]
        }
      ]
    },
    {
      id: 'licences',
      heading: 'About these licences',
      blocks: ['The MIT, ISC and BSD licences let anyone use, change and share the software, as long as the copyright notice and licence text stay with it. The Apache License 2.0 also grants patent rights and asks that changes are noted. The ODbL asks that OpenStreetMap is credited and that improvements to its data are shared alike.']
    }
  ]
};

export const LEGAL_DOCS = { terms: TERMS, privacy: PRIVACY, guidelines: GUIDELINES, 'creator-terms': CREATOR_TERMS, retention: RETENTION, 'open-source': OPEN_SOURCE };
// Listed under Other legal.
export const OTHER_LEGAL = ['guidelines', 'creator-terms', 'retention', 'open-source'];
export const isLegalDoc = (id) => Object.prototype.hasOwnProperty.call(LEGAL_DOCS, id);
