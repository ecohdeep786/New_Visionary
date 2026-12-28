const rows = {
  files: ['Import an editable copy', 'संपादन के लिए कॉपी आयात करें', 'সম্পাদনাযোগ্য কপি আমদানি করুন'],
  destination: ['TXT and Markdown open in Documents. CSV opens in Sheets with formulas kept as text.', 'TXT और Markdown दस्तावेज़ में खुलेंगे। CSV शीट्स में खुलेगी और फ़ॉर्मूले टेक्स्ट के तौर पर रहेंगे।', 'TXT ও Markdown ডকুমেন্টে খুলবে। CSV শিটে খুলবে, সূত্রগুলি লেখা হিসেবেই থাকবে।'],
  fileType: ['Choose a UTF-8 TXT, Markdown or CSV file up to 20 KB.', '20 KB तक की UTF-8 TXT, Markdown या CSV फ़ाइल चुनें।', '২০ KB পর্যন্ত UTF-8 TXT, Markdown বা CSV ফাইল বাছুন।'],
  replace: ['Replace sheet data', 'शीट का डेटा बदलें', 'শিটের তথ্য প্রতিস্থাপন করুন'],
  replaceNotice: ['This replaces all cells in the selected sheet. The original CSV stays on this device. Formulas are imported as text.', 'चुनी हुई शीट के सभी सेल बदल जाएँगे। मूल CSV इस डिवाइस पर रहेगी। फ़ॉर्मूले टेक्स्ट के रूप में आयात होंगे।', 'নির্বাচিত শিটের সব ঘরের তথ্য বদলে যাবে। মূল CSV এই ডিভাইসেই থাকবে। সূত্রগুলি লেখা হিসেবে আমদানি হবে।'],
  changed: ['The workbook changed. Select the sheet and file again.', 'वर्कबुक बदल गई है। शीट और फ़ाइल फिर से चुनें।', 'ওয়ার্কবুক বদলেছে। শিট আর ফাইল আবার বাছুন।'],
  action: ['Import', 'आयात करें', 'আমদানি করুন'],
  documents: ['Import a document', 'दस्तावेज़ आयात करें', 'নথি আমদানি করুন'],
  sheets: ['Import a spreadsheet', 'स्प्रेडशीट आयात करें', 'স্প্রেডশিট আমদানি করুন'],
  slides: ['Import a presentation', 'प्रस्तुति आयात करें', 'উপস্থাপনা আমদানি করুন'],
  choose: ['Import from device', 'डिवाइस से आयात करें', 'ডিভাইস থেকে আমদানি করুন'],
  chooseAgain: ['Choose another file', 'दूसरी फ़ाइल चुनें', 'অন্য ফাইল বাছুন'],
  documentType: ['Choose a UTF-8 TXT or Markdown file up to 20 KB.', '20 KB तक की UTF-8 TXT या Markdown फ़ाइल चुनें।', '২০ KB পর্যন্ত UTF-8 TXT বা Markdown ফাইল বাছুন।'],
  sheetType: ['Choose a UTF-8 CSV file up to 20 KB. Formulas stay as text.', '20 KB तक की UTF-8 CSV फ़ाइल चुनें। फ़ॉर्मूले टेक्स्ट रहेंगे।', '২০ KB পর্যন্ত UTF-8 CSV ফাইল বাছুন। সূত্রগুলি লেখা হিসেবেই থাকবে।'],
  notice: ['The original file stays on your device. Only the copy name and converted content are saved in this workspace.', 'मूल फ़ाइल आपके डिवाइस पर रहेगी। इस कार्यक्षेत्र में सिर्फ़ कॉपी का नाम और बदली हुई सामग्री सहेजी जाएगी।', 'মূল ফাইলটি আপনার ডিভাইসেই থাকবে। এই কর্মক্ষেত্রে শুধু কপির নাম আর রূপান্তরিত বিষয়বস্তু সংরক্ষিত হবে।'],
  reading: ['Reading file…', 'फ़ाइल पढ़ी जा रही है…', 'ফাইল পড়া হচ্ছে…'],
  title: ['Copy name', 'कॉपी का नाम', 'কপির নাম'],
  documentName: ['Imported document', 'आयात किया गया दस्तावेज़', 'আমদানি করা নথি'],
  sheetName: ['Imported spreadsheet', 'आयात की गई स्प्रेडशीट', 'আমদানি করা স্প্রেডশিট'],
  save: ['Create editable copy', 'संपादन के लिए कॉपी बनाएँ', 'সম্পাদনাযোগ্য কপি তৈরি করুন'],
  saving: ['Creating copy…', 'कॉपी बन रही है…', 'কপি তৈরি হচ্ছে…'],
  empty: ['This file is empty. Choose a file with content.', 'यह फ़ाइल खाली है। सामग्री वाली फ़ाइल चुनें।', 'এই ফাইলটি খালি। বিষয়বস্তু আছে এমন ফাইল বাছুন।'],
  encoding: ['Save the file as UTF-8 text and choose it again.', 'फ़ाइल को UTF-8 टेक्स्ट के रूप में सहेजें और फिर चुनें।', 'ফাইলটি UTF-8 লেখা হিসেবে সংরক্ষণ করে আবার বাছুন।'],
  sourceLimit: ['Choose a file of 20 KB or less.', '20 KB या उससे छोटी फ़ाइल चुनें।', '২০ KB বা তার ছোট ফাইল বাছুন।'],
  convertedLimit: ['This copy would be too large to save. Split the file into smaller parts and try again.', 'यह कॉपी सहेजने के लिए बहुत बड़ी है। फ़ाइल को छोटे हिस्सों में बाँटकर फिर कोशिश करें।', 'কপিটি সংরক্ষণ করার পক্ষে খুব বড়। ফাইলটি ছোট অংশে ভাগ করে আবার চেষ্টা করুন।'],
  unreadable: ['We couldn’t read the whole file. Choose it again.', 'पूरी फ़ाइल नहीं पढ़ पाए। इसे फिर से चुनें।', 'পুরো ফাইলটি পড়া যায়নি। আবার বাছুন।'],
  csv: ['Check the CSV quotes and use the same number of columns in every row.', 'CSV के उद्धरण चिह्न जाँचें और हर पंक्ति में बराबर कॉलम रखें।', 'CSV ফাইলের উদ্ধৃতি চিহ্ন পরীক্ষা করুন। প্রতিটি সারিতে সমান সংখ্যক কলাম রাখুন।'],
  csvLimit: ['Use up to 200 rows, 26 columns and 1,000 characters per cell.', 'अधिकतम 200 पंक्तियाँ, 26 कॉलम और हर सेल में 1,000 अक्षर रखें।', 'সর্বোচ্চ ২০০টি সারি, ২৬টি কলাম আর প্রতি ঘরে ১,০০০টি অক্ষর রাখুন।'],
  markdown: ['Check the Markdown tables and close each code block.', 'Markdown की तालिकाएँ जाँचें और हर कोड ब्लॉक बंद करें।', 'Markdown সারণিগুলি পরীক্ষা করুন এবং প্রতিটি কোড ব্লক বন্ধ করুন।'],
  documentLimit: ['Shorten long paragraphs, lists, tables or code blocks before importing.', 'आयात से पहले लंबे अनुच्छेद, सूचियाँ, तालिकाएँ या कोड ब्लॉक छोटे करें।', 'আমদানির আগে বড় অনুচ্ছেদ, তালিকা, সারণি বা কোড ব্লক ছোট করুন।'],
  titleError: ['Enter a copy name of 1 to 180 characters.', 'कॉपी के लिए 1 से 180 अक्षरों का नाम लिखें।', 'কপির জন্য ১ থেকে ১৮০ অক্ষরের নাম লিখুন।'],
  denied: ['You can’t create a copy here. Check your workspace access.', 'आप यहाँ कॉपी नहीं बना सकते। कार्यक्षेत्र की अनुमति जाँचें।', 'এখানে কপি তৈরি করা যাচ্ছে না। কর্মক্ষেত্রে আপনার অনুমতি পরীক্ষা করুন।'],
  failed: ['This copy couldn’t be saved. Check the file and try again.', 'यह कॉपी नहीं सहेज पाए। फ़ाइल जाँचें और फिर कोशिश करें।', 'কপিটি সংরক্ষণ করা যায়নি। ফাইলটি পরীক্ষা করে আবার চেষ্টা করুন।'],
  uncertain: ['We couldn’t confirm the save. Close this window and check your library before importing again.', 'सहेजने की पुष्टि नहीं हो सकी। दोबारा आयात से पहले यह विंडो बंद करके अपनी लाइब्रेरी जाँचें।', 'সংরক্ষণ হয়েছে কি না নিশ্চিত করা যায়নি। আবার আমদানির আগে এই উইন্ডোটি বন্ধ করে লাইব্রেরি দেখুন।'],
};

export function deviceImportCopy(locale = 'en') {
  const language = locale.split('-')[0];
  const column = language === 'hi' ? 1 : language === 'bn' ? 2 : 0;
  return Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[column]]));
}
