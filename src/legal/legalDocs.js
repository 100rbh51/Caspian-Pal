// The Terms of Service and Privacy Policy, shown inside the app by LegalReaderScreen.
// Each section has blocks: a string is a paragraph, { list: [...] } is a bulleted list.
// Keep these in step with how the app really works (ID checks, live location, deletion), and change
// LEGAL_UPDATED whenever the wording changes.
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '../privacyDefaults';

export const LEGAL_UPDATED = '25 December 2026';

const TERMS = {
  id: 'terms',
  title: 'Terms of Service',
  noun: 'these terms',
  webUrl: TERMS_OF_SERVICE_URL,
  intro: 'These terms are the agreement between you and Caspian Pal for using the app and caspianpal.me. Please read them together with our Privacy Policy, which explains how we look after your information.',
  summary: [
    'You must be 18 or older, and your profile must be the real you.',
    'You own what you post. You let us show it to the people your settings allow.',
    'Hosting or joining a trip needs a verified government ID. Trips are plans between travellers; we are not a travel agent.',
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
        'The full Community & travel safety guidelines are in Settings and privacy, under Additional resources.'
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
        'You can delete your account at any time in Settings and privacy → Your account → Deactivate your account → Delete account. This permanently removes your profile, posts, Reels, messages, the trips you host and your uploaded files. You can download your data first.',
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
  webUrl: PRIVACY_POLICY_URL,
  intro: 'This policy explains what information Caspian Pal collects, why we need it, who can see it, and the choices you have. It covers the app and caspianpal.me.',
  summary: [
    'We don’t sell your data and we don’t show ads.',
    'Your full government ID number never leaves your phone. We keep a locked, one-way fingerprint of it and its last 4 characters.',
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
            'What you create: posts, Reels, stories, comments, likes, saves, collections, messages, communities, trip plans, trip chats and expense records.',
            'Government ID check: the ID type, the name and date of birth on it, the last 4 characters of the number, a one-way fingerprint of the number, and photos of the ID and a selfie.',
            'Safety details: your emergency contact’s name and phone number, your safety check-in setting, reports you send and messages to our support team.'
          ]
        },
        'Information we collect when you use the app:',
        {
          list: [
            'Your live location, only while you share it on a trip.',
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
            'Your full ID number never leaves your phone. Before anything is sent, your phone turns it into a one-way fingerprint (a hash).',
            'Our server locks that fingerprint again with a secret key kept in a secure vault, making it a salted, keyed hash. It can’t be turned back into your number, and we use it only to make sure one ID verifies only one account.',
            'We keep only the last 4 characters of the number, so you and our review team can tell which ID you used. We never store your Aadhaar number, or any other ID number, in plain form.',
            'The ID photos and selfie go into a private, encrypted storage folder that belongs to your account. Only the Caspian Pal review team can open them, through links that expire after 5 minutes.',
            'Other members never see your ID. They only see the Verified badge.',
            'Every review decision (approve, reject or remove) is logged.',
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
            'Maps show tiles and place names from OpenStreetMap, so your phone contacts their servers when you view a map or search for a place. Open in Maps hands the destination to your maps app.',
            'Your home city is only what you type in your profile.'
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
            'Your name, username and profile photo can always be seen, so people can find you.',
            'With a public account, anyone on Caspian Pal can see your profile, posts and Reels. With a private account, only followers you approve can.',
            'Stories follow your story settings, including Close Friends and Hide your story from.',
            'Trips you host appear in Explore with their plan, dates and budget. When you ask to join a trip, its host sees your profile. Trip members see each other and the trip chat.',
            'Messages are seen only by the people in the chat.',
            'Your emergency contact is seen only by you. Your ID is seen only by our review team.'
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
            'When you delete your account, we permanently remove your profile, posts, Reels, messages, the trips you host and all your uploaded files, including ID photos.',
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
            'See and download your data in Settings and privacy → Your account → Download an archive of your data.',
            'Correct it by editing your profile and travel preferences at any time.',
            'Choose who sees you with a private account, story settings, Close Friends, mute, block and restrict.',
            'Choose your notifications and suggestions in Settings and privacy and in Travel preferences.',
            'Delete your account in Settings and privacy → Your account → Deactivate your account → Delete account.'
          ]
        },
        'Under India’s Digital Personal Data Protection Act, 2023, you can also ask us to access, correct or erase your data, and raise a grievance with us. Write to us and we will help.'
      ]
    },
    {
      id: 'children',
      heading: 'Children',
      blocks: [
        'Caspian Pal is only for people aged 18 and over. If we learn that an account belongs to someone younger, we remove it. We have zero tolerance for content that sexualises or endangers children, and we report it to the authorities.'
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

export const LEGAL_DOCS = { terms: TERMS, privacy: PRIVACY };
export const isLegalDoc = (id) => Object.prototype.hasOwnProperty.call(LEGAL_DOCS, id);
