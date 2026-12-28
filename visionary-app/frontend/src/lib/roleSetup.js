import { invitationPanelPath } from '../services/connectedWorkspaces.js';
import { guardianMode } from '../services/guardianClient.js';

export function hasOrganizationRole(workspace) {
  return workspace?.isPersonal === false && ['OWNER', 'ADMIN'].includes(workspace.role);
}

// Membership and policy checks belong to the destination. Only suggest
// switches to memberships returned by the signed-in workspace provider.
export function roleSetup(account, active, memberships) {
  if (account.identity === 'parent') {
    if (guardianMode(account, active, '/dashboard/connections')) return 'connect';
    if (account.account_features?.guardian && memberships.some(row => row.isPersonal && row.role === 'OWNER')) return 'personal';
    return 'sharing';
  }
  if (account.account_features?.organization && memberships.some(row =>
    row.id !== active?.id && hasOrganizationRole(row))) return 'switch';
  if (!active?.isPersonal) return 'access';
  return account.account_features?.institution_invitations ? 'join' : 'request';
}

const organizationContact = '/contact#organization-enquiries';
const paths = {
  connect: '/dashboard/connections', personal: '/dashboard/workspaces', sharing: '/contact',
  switch: '/dashboard/workspaces', join: invitationPanelPath, request: organizationContact, access: organizationContact,
};

const en = {
  connect: ['Connect with a child', 'Ask the learner for a private sharing reference from Connections. Reports open after review and consent.', 'Request sharing'],
  personal: ['Use your personal workspace', 'Family reports and sharing requests stay in your personal workspace.', 'Switch workspaces'],
  sharing: ['Family sharing needs access', 'Progress sharing is unavailable for this account. Ask Visionary about access without including your child’s personal details.', 'Contact Visionary'],
  switch: ['Open your organization', 'Choose the shared workspace where you have administrator access.', 'Switch workspaces'],
  join: ['Join your organization', 'Use the invitation from your administrator. If you’re setting up a new organization, contact Visionary for approval.', 'Use an invitation'],
  request: ['Set up your organization', 'Your personal workspace is ready. Contact Visionary to set up an approved workspace for your team.', 'Contact Visionary'],
  access: ['Administrator access required', 'Ask the owner to check your permissions and the organization’s approval status.', 'Contact Visionary'],
};
const hi = {
  connect: ['अपने बच्चे से जुड़ें', 'विद्यार्थी से संपर्क पेज पर दिया गया निजी रेफ़रेंस माँगें। समीक्षा और सहमति के बाद रिपोर्ट खुलेंगी।', 'साझा करने का अनुरोध करें'],
  personal: ['अपना निजी कार्यक्षेत्र खोलें', 'परिवार की रिपोर्ट और साझा करने के अनुरोध आपके निजी कार्यक्षेत्र में रहते हैं।', 'कार्यक्षेत्र बदलें'],
  sharing: ['परिवार के साथ साझा करने की अनुमति चाहिए', 'इस खाते से प्रगति साझा नहीं की जा सकती। बच्चे की निजी जानकारी भेजे बिना Visionary से अनुमति के बारे में पूछें।', 'Visionary से संपर्क करें'],
  switch: ['अपना संगठन खोलें', 'वह साझा कार्यक्षेत्र चुनें जहाँ आपके पास व्यवस्थापक की अनुमति है।', 'कार्यक्षेत्र बदलें'],
  join: ['अपने संगठन से जुड़ें', 'व्यवस्थापक के आमंत्रण का उपयोग करें। नए संगठन की मंज़ूरी के लिए Visionary से संपर्क करें।', 'आमंत्रण का उपयोग करें'],
  request: ['अपना संगठन सेट करें', 'आपका निजी कार्यक्षेत्र तैयार है। अपनी टीम के लिए स्वीकृत कार्यक्षेत्र बनाने हेतु Visionary से संपर्क करें।', 'Visionary से संपर्क करें'],
  access: ['व्यवस्थापक की अनुमति चाहिए', 'मालिक से अपनी अनुमतियों और संगठन की मंज़ूरी की स्थिति जाँचने को कहें।', 'Visionary से संपर्क करें'],
};
const bn = {
  connect: ['আপনার সন্তানের সঙ্গে যুক্ত হন', 'শিক্ষার্থীর কাছে সংযোগ পৃষ্ঠার ব্যক্তিগত রেফারেন্সটি চান। পর্যালোচনা ও সম্মতির পরে রিপোর্ট খুলবে।', 'শেয়ারের অনুরোধ করুন'],
  personal: ['আপনার ব্যক্তিগত কর্মক্ষেত্র খুলুন', 'পারিবারিক রিপোর্ট এবং শেয়ার করার অনুরোধগুলি আপনার ব্যক্তিগত কর্মক্ষেত্রে থাকে।', 'কর্মক্ষেত্র বদলান'],
  sharing: ['পরিবারের সঙ্গে শেয়ার করার অনুমতি প্রয়োজন', 'এই অ্যাকাউন্টে অগ্রগতি শেয়ার করা যায় না। সন্তানের ব্যক্তিগত তথ্য না দিয়ে Visionary-র কাছে অনুমতি সম্পর্কে জানুন।', 'Visionary-র সঙ্গে যোগাযোগ করুন'],
  switch: ['আপনার সংস্থা খুলুন', 'প্রশাসকের অধিকার আছে এমন শেয়ার করা কর্মক্ষেত্র বেছে নিন।', 'কর্মক্ষেত্র বদলান'],
  join: ['আপনার সংস্থায় যোগ দিন', 'প্রশাসকের আমন্ত্রণ ব্যবহার করুন। নতুন সংস্থার অনুমোদনের জন্য Visionary-র সঙ্গে যোগাযোগ করুন।', 'আমন্ত্রণ ব্যবহার করুন'],
  request: ['আপনার সংস্থা সেট আপ করুন', 'আপনার ব্যক্তিগত কর্মক্ষেত্র প্রস্তুত। দলের জন্য অনুমোদিত কর্মক্ষেত্র তৈরি করতে Visionary-র সঙ্গে যোগাযোগ করুন।', 'Visionary-র সঙ্গে যোগাযোগ করুন'],
  access: ['প্রশাসকের অনুমতি প্রয়োজন', 'মালিককে আপনার অধিকার এবং সংস্থার অনুমোদন যাচাই করতে বলুন।', 'Visionary-র সঙ্গে যোগাযোগ করুন'],
};

export function roleSetupAction(kind, locale) {
  const [title, detail, label] = ({ hi, bn })[locale]?.[kind] ?? en[kind];
  return { title, detail, label, to: paths[kind] };
}
