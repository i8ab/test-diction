/**
 * Adhkar content — every text here is copied verbatim from the Arabic of
 * "Hisn al-Muslim" (Fortress of the Muslim) as published on sunnah.com.
 *
 * Rules for anyone editing this file:
 *   - `ar` is the dhikr exactly as published. Never shorten it, paraphrase it,
 *     re-type it from memory or "fix" its diacritics.
 *   - `count` is the repetition count the source gives for that dhikr
 *     (the parenthetical in the Arabic, e.g. "(ثلاث مرات)", or the source's
 *     English note). It is never inferred.
 *   - `refAr` is the source line shown under the text, in Arabic, in both
 *     interface languages (the owner asked for it in Arabic always). It is
 *     built from the citation the source prints for that dhikr, e.g.
 *     "Al-Bukhari 1/181, Muslim 1/419" -> "رواه البخاري (١/١٨١)، ومسلم (١/٤١٩)".
 *     It never states more than the source's own citation.
 *   - `refEn` keeps the source's full English reference exactly as published,
 *     for provenance and for anyone verifying an entry later. It is not shown.
 *   - `src` is the page the text was verified against. Adding an entry means
 *     adding its verified source page too.
 *   - If a text cannot be verified, leave it out instead of approximating it.
 *
 * `when` marks the few items that belong to one half of the day only.
 */

export const ADHKAR_SOURCE = {
  bookAr: "حصن المسلم من أذكار الكتاب والسنة — سعيد بن علي بن وهف القحطاني",
  bookEn: "Hisn al-Muslim (Fortress of the Muslim)",
  url: "https://sunnah.com/hisn",
  noteAr: "النص والعدد والمصدر منقول كما ورد في المصدر.",
  noteEn: "Text, count and reference are taken as published.",
};

export const ADHKAR_GROUPS = [
  {
    "id": "morningEvening",
    "titleAr": "أذكار الصباح والمساء",
    "titleEn": "Morning & evening",
    "items": [
      {
        "id": "morningEvening-75a",
        "ar": "الْحَمْدُ لِلَّهِ وَحْدَهُ، وَالصَّلاَةُ وَالسَّلاَمُ عَلَى مَنْ لاَ نَبِيَّ بَعْدَهُ",
        "count": 1,
        "src": "https://sunnah.com/hisn/75",
        "refAr": "رواه أبو داود (٢/٦٩٨)",
        "refEn": "Anas (RA) said that he heard the Prophet (ﷺ) say: \"That I sit with people remembering Almighty Allah from the morning (Fajr) prayer until sunrise is more beloved to me than freeing four slaves from among the Children of Isma'il. That I sit with people remembering Allah from the afternoon ('Asr) prayer, until the sun sets, is more beloved to me than freeing four slaves from among the Children of Isma'il.\" This was reported by Abu Dawud (no. 3667). Al-Albani graded it good in Sahih Abu Dawud 2/698."
      },
      {
        "id": "morningEvening-75",
        "ar": "(أعوذ بالله من الشيطان الرجيم) ﴿اللّهُ لاَ إِلَـهَ إِلاَّ هُوَ الْحَيُّ الْقَيُّومُ لاَ تَأْخُذُهُ سِنَةٌ وَلاَ نَوْمٌ لَّهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الأَرْضِ مَن ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلاَّ بِإِذْنِهِ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ وَلاَ يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلاَّ بِمَا شَاء وَسِعَ كُرْسِيُّهُ السَّمَاوَاتِ وَالأَرْضَ وَلاَ يَؤُودُهُ حِفْظُهُمَا وَهُوَ الْعَلِيُّ الْعَظِيمُ﴾",
        "count": 1,
        "src": "https://sunnah.com/hisn/76",
        "refAr": "رواه الحاكم (١/٥٦٢)",
        "refEn": "Whoever says this when he rises in the morning will be protected from jinns until he retires in the evening, and whoever says it when retiring in the evening will be protected from them until he rises in the morning. It was reported by Al-Hakim 1 / 562, Al-Albani graded it as authentic in Sahihut-Targhib wat-Tarhib 1/273, and traces it to An-Nasa'i and At-Tabarani. He says that At-Tabarani's chain of transmission is reliable (Jayyid)."
      },
      {
        "id": "morningEvening-76",
        "ar": "بسم الله الرحمن الرحيم { قُلْ هُوَ اللَّهُ أَحَدٌ * اللَّهُ الصَّمَدُ * لَمْ يَلِدْ وَلَمْ يُولَدْ * لَمْ يَكُن لَّهُ كُفُواً أَحَدٌ }\nبسم الله الرحمن الرحيم { قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ * مِن شَرِّ مَا خَلَقَ * وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ * وَمِن شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ * وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ }\nبسم الله الرحمن الرحيم { قُلْ أَعُوذُ بِرَبِّ النَّاسِ * مَلِكِ النَّاسِ * إِلَهِ النَّاسِ * مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ * الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ * مِنَ الْجِنَّةِ وَالنَّاسِ } (ثلاث مرات)",
        "count": 3,
        "src": "https://sunnah.com/hisn/77",
        "refAr": "رواه أبو داود (٤/٣٢٢)، والترمذي (٥/٥٦٧)، والترمذي (٣/١٨٢)",
        "refEn": "Al-Ikhlas 112:1-4, Al-Falaq 113:1-5, An-Nas 114:1-6. Whoever recites these three times in the morning and in the evening, they will suffice him (as a protection) against everything. The Hadith was reported by Abu Dawud 4/322, and At-Tirmidhi 5/567. See Al-Albani's Sahih At-Tirmidhi 3/182."
      },
      {
        "id": "morningEvening-77",
        "ar": "أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ وَالْحَمْدُ لِلَّهِ، لاَ إِلَهَ إلاَّ اللَّهُ وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، رَبِّ أَسْأَلُكَ خَيْرَ مَا فِي هَذَا الْيَوْمِ وَخَيرَ مَا بَعْدَهُ، وَأَعُوذُ بِكَ مِنْ شَرِّ مَا فِي هَذَا الْيَوْمِ وَشَرِّ مَا بَعْدَهُ، رَبِّ أَعُوذُ بِكَ مِنَ الْكَسَلِ وَسُوءِ الْكِبَرِ، رَبِّ أَعُوذُ بِكَ مِنْ عَذَابٍ فِي النَّارِ وَعَذَابٍ فِي القَـبْر.",
        "count": 1,
        "src": "https://sunnah.com/hisn/78",
        "refAr": "رواه مسلم (٤/٢٠٨٨)",
        "refEn": "1 When you say this in the evening you should say Amsaynā wa amsal-mulku lillāh: \"We have ended another day and with it, all dominion is Allah's. 2 When you say this in the evening you should say: Rabbi as'aluka khayra mā fī hāthihil-laylati, wa khayra mā ba\\`dahā, wa a\\`ūthu bika min sharri mā fī hāthihil-laylati wa sharri mā ba\\`dahā: \"I ask You for the good things of this night and of the nights that come after it and I seek refuge in You from the evil of this night and of the nights that come after it.\" 3 Muslim 4/2088."
      },
      {
        "id": "morningEvening-78",
        "ar": "اللّهُـمَّ بِكَ أَصْـبَحْنا وَبِكَ أَمْسَـينا وَبِكَ نَحْـيا وَبِكَ نَمـوتُ وَإِلَـيْكَ النِّـشور\nوإذا أمسي فليقل : اللهم بك أمسينا وبك أصبحنا وبك نحيا وبك نموت وإليك المصير",
        "count": 1,
        "src": "https://sunnah.com/hisn/79",
        "refAr": "رواه الترمذي (٣/١٤٢)",
        "refEn": "Sahih At-Tirmidhi 3/142.'"
      },
      {
        "id": "morningEvening-79",
        "ar": "اللّهـمَّ أَنْتَ رَبِّـي لا إلهَ إلاّ أَنْتَ خَلَقْتَنـي وَأَنا عَبْـدُك وَأَنا عَلـى عَهْـدِكَ وَوَعْـدِكَ ما اسْتَـطَعْـت أَعـوذُ بِكَ مِنْ شَـرِّ ما صَنَـعْت أَبـوءُ لَـكَ بِنِعْـمَتِـكَ عَلَـيَّ وَأَبـوءُ بِذَنْـبي فَاغْفـِرْ لي فَإِنَّـهُ لا يَغْـفِرُ الذُّنـوبَ إِلاّ أَنْتَ",
        "count": 1,
        "src": "https://sunnah.com/hisn/80",
        "refAr": "رواه البخاري (٧/١٥٠)",
        "refEn": "Whoever recites this with conviction in the evening and dies during that night shall enter Paradise, and whoever recites it with conviction in the morning and dies during that day shall enter Paradise, Al-Bukhari 7/150. Other reports are in An-Nasa'i and At-Tirmidhi."
      },
      {
        "id": "morningEvening-80",
        "ar": "اللّهُـمَّ إِنِّـي أَصْبَـحْتُ أَُشْـهِدُك ، وَأُشْـهِدُ حَمَلَـةَ عَـرْشِـك ، وَمَلائِكَتِك ، وَجَمـيعَ خَلْـقِك ، أَنَّـكَ أَنْـتَ اللهُ لا إلهَ إلاّ أَنْـتَ وَحْـدَكَ لا شَريكَ لَـك ، وَأَنَّ ُ مُحَمّـداً عَبْـدُكَ وَرَسـولُـك . (أربع مرات حينَ يصْبِح أوْ يمسي)",
        "count": 4,
        "src": "https://sunnah.com/hisn/81",
        "refAr": "رواه أبو داود (٤/٣١٧)",
        "refEn": "1 When you say this in the evening you should say, Allāhumma innī amsaytu. . . .: \"O Allah, I have ended another day...\" 2 \"Allah will spare whoever says this four times in the morning or evening from the fire of Hell.\" Abu Dawud 4/317. It was also reported by Al-Bukhari in Al-'Adab Al-Mufrad, An-Nasa'i in 'Amalul-Yawm wal-Laylah and Ibn As-Sunni. Nasa'i's and Abu Dawud's chains of transmission are good (Hasan), Ibn Baz, p. 23."
      },
      {
        "id": "morningEvening-81",
        "ar": "اللّهُـمَّ ما أَصْبَـَحَ بي مِـنْ نِعْـمَةٍ أَو بِأَحَـدٍ مِـنْ خَلْـقِك ، فَمِـنْكَ وَحْـدَكَ لا شريكَ لَـك ، فَلَـكَ الْحَمْـدُ وَلَـكَ الشُّكْـر",
        "count": 1,
        "src": "https://sunnah.com/hisn/82",
        "refAr": "رواه أبو داود (٤/٣١٨)",
        "refEn": "1 When you say this in the evening, you should say: Allāhumma mā 'amsā bī...: \"O Allah, as I... enter this evening...\" 2 Whoever recites this in the morning, has completed his obligation to thank Allah for that day; and whoever says it in the evening, has completed his obligation for that night. Abu Dawud 4/318, An-Nasa'i 'Amalul-Yawm wal-Laylah (no. 7), Ibn As-Sunni (no. 41), Ibn Hibban (no. 2361). Its chain of transmission is good (Hasan), Ibn Baz, p. 24."
      },
      {
        "id": "morningEvening-82",
        "ar": "اللّهُـمَّ عافِـني في بَدَنـي، اللّهُـمَّ عافِـني في سَمْـعي، اللّهُـمَّ عافِـني في بَصَـري، لا إلهَ إلاّ اللّه أَنْـتَ. اللّهُـمَّ إِنّـي أَعـوذُبِكَ مِنَ الْكُـفر، وَالفَـقْر، وَأَعـوذُ بِكَ مِنْ عَذابِ القَـبْر، لا إلهَ إلاّ أَنْـتَ. (ثلاث مرات)",
        "count": 3,
        "src": "https://sunnah.com/hisn/83",
        "refAr": "رواه أبو داود (٤/٣٢٤)، وأحمد (٥/٤٢)",
        "refEn": "Abu Dawud 4/324, Ahmad 5/42, An-Nasa'i, 'Amalul-Yawm wal-Laylah (no. 22), Ibn As-Sunni (no. 69), Al-Bukhari Al-'Adab Al-Mufrad. Its chain of transmission is good (Hasan), Ibn Baz, p. 26."
      },
      {
        "id": "morningEvening-83",
        "ar": "حَسْبِـيَ اللّهُ لا إلهَ إلاّ هُوَ عَلَـيهِ تَوَكَّـلتُ وَهُوَ رَبُّ العَرْشِ العَظـيم.(سبع مرات)",
        "count": 7,
        "src": "https://sunnah.com/hisn/84",
        "refAr": "رواه أبو داود (٤/٣٢١)",
        "refEn": "Allah will grant whoever recites this seven times in the morning or evening whatever he desires from this world or the next, Ibn As-Sunni (no. 71), Abu Dawud 4/321. Both reports are attributed directly to the Prophet j§ (Marfu1). The chain of transmission is sound (Sahih). Ibn As-Sunni."
      },
      {
        "id": "morningEvening-84",
        "ar": "اللّهُـمَّ إِنِّـي أسْـأَلُـكَ العَـفْوَ وَالعـافِـيةَ في الدُّنْـيا وَالآخِـرَة ، اللّهُـمَّ إِنِّـي أسْـأَلُـكَ العَـفْوَ وَالعـافِـيةَ في ديني وَدُنْـيايَ وَأهْـلي وَمالـي ، اللّهُـمَّ اسْتُـرْ عـوْراتي وَآمِـنْ رَوْعاتـي ، اللّهُـمَّ احْفَظْـني مِن بَـينِ يَدَيَّ وَمِن خَلْفـي وَعَن يَمـيني وَعَن شِمـالي ، وَمِن فَوْقـي ، وَأَعـوذُ بِعَظَمَـتِكَ أَن أُغْـتالَ مِن تَحْتـي",
        "count": 1,
        "src": "https://sunnah.com/hisn/85",
        "refAr": "رواه ابن ماجه (٢/٣٣٢)",
        "refEn": "Sahih Ibn Majah 2/332 and Abu Dawud."
      },
      {
        "id": "morningEvening-85",
        "ar": "اللّهُـمَّ عالِـمَ الغَـيْبِ وَالشّـهادَةِ فاطِـرَ السّماواتِ وَالأرْضِ رَبَّ كـلِّ شَـيءٍ وَمَليـكَه ، أَشْهَـدُ أَنْ لا إِلـهَ إِلاّ أَنْت ، أَعـوذُ بِكَ مِن شَـرِّ نَفْسـي وَمِن شَـرِّ الشَّيْـطانِ وَشِـرْكِه ، وَأَنْ أَقْتَـرِفَ عَلـى نَفْسـي سوءاً أَوْ أَجُـرَّهُ إِلـى مُسْـلِم",
        "count": 1,
        "src": "https://sunnah.com/hisn/86",
        "refAr": "رواه الترمذي (٣/١٤٢)",
        "refEn": "Sahih At-Tirmidhi 3/142 and AbuDawud."
      },
      {
        "id": "morningEvening-86",
        "ar": "بِسـمِ اللهِ الذي لا يَضُـرُّ مَعَ اسمِـهِ شَيءٌ في الأرْضِ وَلا في السّمـاءِ وَهـوَ السّمـيعُ العَلـيم . (ثلاث مرات)",
        "count": 3,
        "src": "https://sunnah.com/hisn/87",
        "refAr": "رواه أبو داود (٤/٣٢٣)، والترمذي (٥/٤٦٥)، وابن ماجه (٢/٣٣٢)",
        "refEn": "\"Whoever recites it three times in the morning will not be afflicted by any calamity before evening, and whoever recites it three times in the evening will not be overtaken by any calamity before morning.\" Abu Dawud 4/323, At-Tirmidhi 5/465, Ibn Majah 2/332, Ahmad. Ibn Majah's chain of transmission is good (Hasan), Ibn Baz, p. 39."
      },
      {
        "id": "morningEvening-87",
        "ar": "رَضيـتُ بِاللهِ رَبَّـاً وَبِالإسْلامِ ديـناً وَبِمُحَـمَّدٍ نَبِيّـاً . (ثلاث مرات)",
        "count": 3,
        "src": "https://sunnah.com/hisn/88",
        "refAr": "رواه أحمد (٤/٣٣٧)، والترمذي (٥/٤٦٥)",
        "refEn": "\"Allah has promised that anyone who says this three times every morning or evening will be pleased on the Day of Resurrection.\" Ahmad 4/ 337, An-Nasa'i, 'Amalul-Yawm wal-Laylah p. 4, Ibn As-Sunni (no. 68), At-Tirmidhi 5/465. Its chain of transmission is good (Hasan), Ibn Baz, p. 39."
      },
      {
        "id": "morningEvening-88",
        "ar": "يا حَـيُّ يا قَيّـومُ بِـرَحْمَـتِكِ أَسْتَـغـيث ، أَصْلِـحْ لي شَـأْنـي كُلَّـه ، وَلا تَكِلـني إِلى نَفْـسي طَـرْفَةَ عَـين",
        "count": 1,
        "src": "https://sunnah.com/hisn/89",
        "refAr": "رواه الحاكم (١/٥٤٥)",
        "refEn": "Its chain of transmission is sound (Sahih), Al-Hakim 1/545, see Albani, Sahihut-Targhib wat-Tarhib, 1/273."
      },
      {
        "id": "morningEvening-89",
        "ar": "أَصْبَـحْـنا وَأَصْبَـحْ المُـلكُ للهِ رَبِّ العـالَمـين ، اللّهُـمَّ إِنِّـي أسْـأَلُـكَ خَـيْرَ هـذا الـيَوْم ، فَـتْحَهُ ، وَنَصْـرَهُ ، وَنـورَهُ وَبَـرَكَتَـهُ ، وَهُـداهُ ، وَأَعـوذُ بِـكَ مِـنْ شَـرِّ ما فـيهِ وَشَـرِّ ما بَعْـدَه\nوإذا أمسى قال: أَمْسَيْـنا وَأَمْسـى المُـلكُ للهِ رَبِّ العـالَمـين ، اللّهُـمَّ إِنِّـي أسْـأَلُـكَ خَـيْرَ هـذهِ اللَّـيْلَة ، فَتْحَهـا ، وَنَصْـرَهـا ، وَنـورَهـا وَبَـرَكَتَـهـا ، وَهُـداهـا ، وَأَعـوذُ بِـكَ مِـنْ شَـرِّ ما فـيهـاِ وَشَـرِّ ما بَعْـدَهـا",
        "count": 1,
        "src": "https://sunnah.com/hisn/90",
        "refAr": "رواه أبو داود (٤/٣٢٢)",
        "refEn": "1 For evening recitation, say here: Allāhumma innī as'aluka khayra hāthihil-laylah: \"My Lord, I ask You for the good things of this night.\" 2 Abu Dawud 4/322. Its transmission chain is good (Hasan). See also Ibn Al-Qayyim, Zadul- Ma'ad 2/273."
      },
      {
        "id": "morningEvening-90",
        "ar": "أَصْـبَحْنا[أَمْسَـينا] علـى فِطْـرَةِ الإسْلام، وَعَلـى كَلِـمَةِ الإخْـلاص، وَعلـى دينِ نَبِـيِّنا مُحَـمَّدٍ وَعَلـى مِلَّـةِ أبينـا إِبْـراهيـمَ حَنيـفاً مُسْلِـماً وَمـا كـانَ مِنَ المُشـرِكيـن",
        "count": 1,
        "src": "https://sunnah.com/hisn/91",
        "refAr": "رواه أحمد (٣/٤٠٦)، والترمذي (٤/٢٠٩)",
        "refEn": "1 When you say this in the evening, you should say: 'Amsaynā \\`alā fiṭratil-Islām...: \"We end this day...\" 2 Ahmad 3/406-7, 5/123, An-Nasa'i, 'Amalul- Yawm wal-Laylah (no. 34), At-Tirmidhi 4/209."
      },
      {
        "id": "morningEvening-91",
        "ar": "سُبْحـانَ اللهِ وَبِحَمْـدِهِ . (مائة مرة)",
        "count": 100,
        "src": "https://sunnah.com/hisn/92",
        "refAr": "رواه البخاري (٤/٢٠٧١)",
        "refEn": "\"Whoever recites this one hundred times in the morning and in the evening will not be surpassed on the Day of Resurrection by anyone having done better than this except for someone who had recited it more. \" Al-Bukhari 4/2071."
      },
      {
        "id": "morningEvening-92",
        "ar": "لا إلهَ إلاّ اللّهُ وحْـدَهُ لا شَـريكَ لهُ، لهُ المُـلْكُ ولهُ الحَمْـد، وهُوَ على كُلّ شَيءٍ قَدير . (عشر مرات أَوْ مرَّةً واحدةً عندَ الكَسَلِ)",
        "count": 10,
        "src": "https://sunnah.com/hisn/93",
        "refAr": "رواه أحمد (٨/٧٠٤)، وأبو داود (٤/٣١٩)، وأحمد (٤/٦٠)، وابن ماجه (٢/٣٣١)",
        "refEn": "1Allah will write ten Hasanaat (rewards) for whoever recites this ten times in the morning, and forgive him ten misdeeds and give him the reward of freeing ten slaves and protect him from Satan. Whoever recites this ten times in the evening will get this same reward. An-Nasa'i, 'Amalul-Yawm wal-Laylah (no. 24). Its chain of transmission is sound (Sahih). Albani 1/272. Abu Hurayrah «fe narrated that the Prophet j§ said: \"Allah will write one hundred Hasanat for whoever says There is no God but Allah alone, He has no partner. To Allah is possession of everything, and to Him all praise is. He is Capable of all things' ten times in the morning, and forgive him one hundred misdeeds. He will have the reward of freeing a slave and will be protected from Satan throughout the day unto dusk. Whoever says it in the evening will have the same reward.\" Ahmad 8/704, 16/293. Its chain of transmission is good (Hasan), Ibn Baz, p. 44. 2 Whoever recites this in the morning, will have the reward of freeing a slave from the Children of Isma'il. Ten Hasanaat (rewards) will be written for him, and he will be forgiven ten misdeeds, raised up ten degrees, and be protected from Satan until evening. Whoever says it in the evening will have the same reward until morning. Abu Dawud 4/319, 3/957, Ahmad 4/ 60, Ibn Majah 2/331, Ibn Al-Qayyim Zadul-Ma'ad 2/388. Its chain of transmission is sound (Sahih). Al-Albani 1/270."
      },
      {
        "id": "morningEvening-93",
        "ar": "لا إلهَ إلاّ اللّهُ وحْـدَهُ لا شَـريكَ لهُ، لهُ المُـلْكُ ولهُ الحَمْـد، وهُوَ على كُلّ شَيءٍ قَدير . (مائة مرة إذا أصبح)",
        "count": 100,
        "src": "https://sunnah.com/hisn/94",
        "refAr": "رواه البخاري (٤/٩٥)، ومسلم (٤/٢٠٧١)",
        "refEn": "Whoever recites this one hundred times a day will have the reward of freeing ten slaves. One hundred Hasanaat (rewards) will be written for him and one hundred misdeeds will be washed away. He will be shielded from Satan until the evening. No one will be able to present anything better than this except for someone who has recited more than this. Al-Bukhari 4/95, Muslim 4/2071.",
        "when": "morning"
      },
      {
        "id": "morningEvening-94",
        "ar": "سُبْحـانَ اللهِ وَبِحَمْـدِهِ عَدَدَ خَلْـقِه ، وَرِضـا نَفْسِـه ، وَزِنَـةَ عَـرْشِـه ، وَمِـدادَ كَلِمـاتِـه . (ثلاث مرات إذا أصبح)",
        "count": 3,
        "src": "https://sunnah.com/hisn/95",
        "refAr": "رواه مسلم (٤/٢٠٩٠)",
        "refEn": "Muslim 4/2090.",
        "when": "morning"
      },
      {
        "id": "morningEvening-95",
        "ar": "اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْماً نَافِعاً، وَرِزْقاً طَيِّباً، وَعَمَلاً مُتَقَبَّلاً (إذا أصبحَ)",
        "count": 1,
        "src": "https://sunnah.com/hisn/96",
        "refAr": "رواه ابن السني، وابن ماجه",
        "refEn": "Ibn As-Sunni, no. 54, Ibn Majah no. 925. Its chain of transmission is good (Hasan), Ibn Al-Qayyim 2/375.",
        "when": "morning"
      },
      {
        "id": "morningEvening-96",
        "ar": "أَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ (مِائَةَ مَرَّةٍ فِي الْيَوْمِ)",
        "count": 100,
        "src": "https://sunnah.com/hisn/97",
        "refAr": "رواه مسلم (٤/٢٠٧٥)",
        "refEn": "Al-Bukhari, cf. Al-Asqalani, Fathul-Bari 11/101, Muslim 4/2075."
      },
      {
        "id": "morningEvening-97",
        "ar": "أَعـوذُ بِكَلِمـاتِ اللّهِ التّـامّـاتِ مِنْ شَـرِّ ما خَلَـق (ثلاث مرات إِذا أمسى)",
        "count": 3,
        "src": "https://sunnah.com/hisn/98",
        "refAr": "رواه أحمد (٢/٢٩٠)، والترمذي (٣/١٨٧)",
        "refEn": "Whoever recites this three times in the evening will be protected from insect stings, Ahmad 2/ 290, An-Nasa'i, 'Amalul-Yawm wal-Laylah no. 590, At-Tirmidhi 3/187, Ibn As-Sunni no. 68. According to Al-Albani, Ibn Majah's (2/266) chain of transmission is sound (Sahih), and following Ibn Baz 45, At-Tirmidhi's report is good (Hasan).",
        "when": "evening"
      },
      {
        "id": "morningEvening-98",
        "ar": "اللَّهُمَّ صَلِّ وَ سَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ (عشر مرات)",
        "count": 10,
        "src": "https://sunnah.com/hisn/99",
        "refAr": "رواه الطبراني",
        "refEn": "The Prophet (ﷺ) said: \"Who recites blessings upon me ten times in the morning and ten times in the evening will obtain my intercession on the Day of Resurrection.\" At-Tabarani reported this Hadith together with two chains of transmission. One of them is reliable (Jayyid). See Haythami's Majma'uz-Zawa'id 10/120, and Al-Albani's Sahihut-Targhib wat-Tarhib 1/273."
      }
    ]
  },
  {
    "id": "waking",
    "titleAr": "أذكار الاستيقاظ",
    "titleEn": "Waking up",
    "items": [
      {
        "id": "waking-1",
        "ar": "الحَمْـدُ لِلّهِ الّذي أَحْـيانا بَعْـدَ ما أَماتَـنا وَإليه النُّـشور",
        "count": 1,
        "src": "https://sunnah.com/hisn/1",
        "refAr": "رواه مسلم (٤/٢٠٨٣)",
        "refEn": "Al-Bukhari, cf. Al-Asqalani, Fathul-Bari 11/113; Muslim 4/2083"
      },
      {
        "id": "waking-2",
        "ar": "لا إلهَ إلاّ اللّهُ وَحْـدَهُ لا شَـريكَ له، لهُ المُلـكُ ولهُ الحَمـد، وهوَ على كلّ شيءٍ قدير، سُـبْحانَ اللهِ، والحمْـدُ لله، ولا إلهَ إلاّ اللهُ واللهُ أكبَر، وَلا حَولَ وَلا قوّة إلاّ باللّهِ العليّ العظيم، رَبِّ اغْفرْ لي",
        "count": 1,
        "src": "https://sunnah.com/hisn/2",
        "refAr": "رواه ابن ماجه (٢/٣٣٥)",
        "refEn": "Whoever says this will be forgiven, and if he supplicates Allah, his prayer will be answered; if he performs ablution and prays, his prayer will be accepted. Al-Bukhari, cf. Al-Asqalani, Fathul-Bari 3/39, among others. The wording here is from Ibn Majah 2/335."
      },
      {
        "id": "waking-3",
        "ar": "الحمدُ للهِ الذي عافاني في جَسَدي وَرَدّ عَليّ روحي وَأَذِنَ لي بِذِكْرِه",
        "count": 1,
        "src": "https://sunnah.com/hisn/3",
        "refAr": "رواه الترمذي (٥/٤٧٣)",
        "refEn": "At-Tirmidhi 5/473. See Al-Albani's Sahih Tirmidhi 3/144."
      }
    ]
  },
  {
    "id": "sleep",
    "titleAr": "أذكار النوم",
    "titleEn": "Before sleep",
    "items": [
      {
        "id": "sleep-99",
        "ar": "يَجْمَعُ كَفَّيْهِ ثُمَّ يَنْفُثُ فِيهِمَا فَيَقْرَأُ فِيهِمَا:\nبِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ {قُلْ هُوَ اللَّهُ أَحَدٌ * اللَّهُ الصَّمَدُ* لَمْ يَلِدْ وَلَمْ يُولَدْ* وَلَمْ يَكُن لَّهُ كُفُواً أَحَدٌ}.\nبِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ {قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ* مِن شَرِّ مَا خَلَقَ* وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ* وَمِن شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ* وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ}.\nبِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ {قُلْ أَعُوذُ بِرَبِّ النَّاسِ* مَلِكِ النَّاسِ* إِلَهِ النَّاسِ* مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ* الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ* مِنَ الْجِنَّةِ وَالنَّاسِ} ثُمَّ يَمْسَحُ بِهِمَا مَا اسْتَطَاعَ مِنْ جَسَدِهِ يَبْدَأُ بِهِمَا عَلَى رَأْسِهِ وَوَجْهِهِ وَمَا أَقبَلَ مِنْ جَسَدِهِ\n(يفعلُ ذلك ثلاثَ مرَّاتٍ)",
        "count": 3,
        "src": "https://sunnah.com/hisn/100",
        "refAr": "رواه مسلم (٤/١٧٢٣)",
        "refEn": "Al-Ikhlas 112:1-4. Bismillāhir-Raḥmānir-Raḥīm. Qul a\\`ūdhu birabbil-falaq. Min sharri mā khalaq. Wa min sharri ghāsiqin idhā waqab. Wa min sharrin-naffāthāti fil-\\`uqad. Wa min sharri ḥāsidin idhā ḥasad. Reference: Al-Falaq 113:1-5. Bismillāhir-Raḥmānir-Raḥīm. Qul a\\`ūdhu birabbin-nās. Malikin-nās. 'Ilāhin-nās. Min sharri ‘l-waswāsil-khannās. Alladhī yuwaswisu fī ṣudūrin-nās. Minal-jinnati wannās. Reference: An-Nas 114:1-6 Hold the palms together, blow (with a little spittle) into them, and recite: \"With the Name of Allah, the Most Gracious, the Most Merciful. Say: He is Allah (the) One. The Self-Sufficient Master, Whom all creatures need, He begets not nor was He begotten, and there is none equal to Him. With the Name of Allah, the Most Gracious, the Most Merciful. Say: I seek refuge with (Allah) the Lord of the daybreak, from the evil of what He has created, and from the evil of the darkening (night) as it comes with its darkness, and from the evil of those who practice witchcraft when they blow in the knots, and from the evil of the envier when he envies. With the Name of Allah, the Most Gracious, the Most Merciful. Say: I seek refuge with (Allah) the Lord of mankind, the King of mankind, the God of mankind, from the evil of the whisperer who withdraws, who whispers in the breasts of mankind, of jinns and men.\" (Then pass your hands over as much of your body as you can reach, beginning with the head and the face, then the entire front of your body. Do this three times.) Reference: Al-Bukhari, cf. Al-Asqalani, Fathul-Bari 9/62, and Muslim 4/ 1723."
      },
      {
        "id": "sleep-100",
        "ar": "((اللَّهُ لاَ إِلَهَ إِلاَّ هُوَ الْحَيُّ الْقَيُّومُ لاَ تَأْخُذُهُ سِنَةٌ وَلاَ نَوْمٌ لَّهُ مَا فِي السَّمَوَاتِ وَمَا فِي الأَرْضِ مَن ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلاَّ بِإِذْنِهِ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ وَلاَ يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلاَّ بِمَا شَاء وَسِعَ كُرْسِيُّهُ السَّمَوَاتِ وَالأَرْضَ وَلاَ يَؤُودُهُ حِفْظُهُمَا وَهُوَ الْعَلِيُّ الْعَظِيمُ))",
        "count": 1,
        "src": "https://sunnah.com/hisn/101",
        "refAr": "رواه البخاري، والعسقلاني",
        "refEn": "Al-Baqarah 2:255. Whoever reads this when he lies down to sleep will have a guardian from Allah remain with him and Satan will not be able to come near him until he rises in the morning. See Al-Bukhari, cf. Al-Asqalani, Fathul-Bari 4/487."
      },
      {
        "id": "sleep-101",
        "ar": "((ءامَنَ الرَّسُولُ بِمَا أُنزِلَ إِلَيْهِ مِن رَّبِّهِ وَالْمُؤْمِنُونَ كُلٌّ ءامَنَ بِاللهِ وَمَلآئِكَتِهِ وَكُتُبِهِ وَرُسُلِهِ لاَ نُفَرِّقُ بَيْنَ أَحَدٍ مِّن رُّسُلِهِ وَقَالُواْ سَمِعْنَا وَأَطَعْنَا غُفْرَانَكَ رَبَّنَا وَإِلَيْكَ الْمَصِيرُ {285} لاَ يُكَلِّفُ اللهُ نَفْسًا إِلاَّ وُسْعَهَا لَهَا مَا كَسَبَتْ وَعَلَيْهَا مَا اكْتَسَبَتْ رَبَّنَا لاَ تُؤَاخِذْنَا إِن نَّسِينَا أَوْ أَخْطَأْنَا رَبَّنَا وَلاَ تَحْمِلْ عَلَيْنَا إِصْرًا كَمَا حَمَلْتَهُ عَلَى الَّذِينَ مِن قَبْلِنَا رَبَّنَا وَلاَ تُحَمِّلْنَا مَا لاَ طَاقَةَ لَنَا بِهِ وَاعْفُ عَنَّا وَاغْفِرْ لَنَا وَارْحَمْنَآ أَنتَ مَوْلاَنَا فَانصُرْنَا عَلَى الْقَوْمِ الْكَافِرِينَ {286}))",
        "count": 1,
        "src": "https://sunnah.com/hisn/102",
        "refAr": "رواه مسلم (١/٥٥٤)",
        "refEn": "Al-Baqarah 2:285-6. These two Verses will be sufficient for anyone who recites them at night before sleeping. Al-Bukhari, cf. Al-Asqalani, Fathul-Bari.9/94, Muslim 1/554."
      },
      {
        "id": "sleep-102",
        "ar": "بِاسْمِكَ رَبِّي وَضَعْتُ جَنْبِي، وَبِكَ أَرْفَعُهُ، فَإِن أَمْسَكْتَ نَفْسِي فارْحَمْهَا، وَإِنْ أَرْسَلْتَهَا فَاحْفَظْهَا بِمَا تَحْفَظُ بِهِ عِبَادَكَ الصَّالِحِينَ",
        "count": 1,
        "src": "https://sunnah.com/hisn/103",
        "refAr": "رواه مسلم (٤/٢٠٨٤)",
        "refEn": "1 \"If any of you rises from his bed and later returns to it, let him dust off his bed with his waist garment three times and mention the Name of Allah, for he does not know what may have entered the bed after him, and when he lies down he should say. . . \". 2 Al-Bukhari 1 1/ 126 and Muslim 4/2084."
      },
      {
        "id": "sleep-103",
        "ar": "اللَّهُمَّ إِنَّكَ خَلَقْتَ نَفْسِي وَأَنْتَ تَوَفَّاهَا، لَكَ مَمَاتُهَا وَمَحْياهَا، إِنْ أَحْيَيْتَهَا فَاحْفَظْهَا، وَإِنْ أَمَتَّهَا فَاغْفِرْ لَهَا. اللَّهُمَّ إِنِّي أَسْأَلُكَ العَافِيَةَ",
        "count": 1,
        "src": "https://sunnah.com/hisn/104",
        "refAr": "رواه مسلم (٤/٢٠٨٣)، وأحمد (٢/٧٩)",
        "refEn": "Muslim 4/2083 and Ahmad 2/79."
      },
      {
        "id": "sleep-104",
        "ar": "اللّهُـمَّ قِنـي عَذابَـكَ يَـوْمَ تَبْـعَثُ عِبـادَك .",
        "count": 1,
        "src": "https://sunnah.com/hisn/105",
        "refAr": "رواه أبو داود (٤/٣١١)، والترمذي (٣/١٤٣)",
        "refEn": "1 \"When the Prophet (ﷺ) wanted to lie down to sleep, he used to place his right hand under his cheek and say...\" 2 Abu Dawud 4/311. See also Al-Albani, Sahih At-Tirmidhi 3/143."
      },
      {
        "id": "sleep-105",
        "ar": "بِاسْـمِكَ اللّهُـمَّ أَمـوتُ وَأَحْـيا",
        "count": 1,
        "src": "https://sunnah.com/hisn/106",
        "refAr": "رواه مسلم (٤/٢٠٨٣)",
        "refEn": "Here, dying and living are metaphors for sleep and wakefulness. This explains why the normal order of these words has been reversed in this Hadith. In other contexts the living is mentioned before dying. See Qur'an Al-Baqarah 2:258, Aal-'Imrdn 3:156, Al-A'raf 7:158 among many other examples, (trans.). See also Al-Asqalani, Fathul-Bari 11/113, Muslim 4/ 2083."
      },
      {
        "id": "sleep-106",
        "ar": "سُبْحَانَ اللَّهِ (ثلاثاً وثلاثين) وَالْحَمْدُ لِلَّهِ (ثلاثاً وثلاثين) وَاللَّهُ أَكْبَرُ (أربعاً وثلاثينَ)",
        "count": 33,
        "src": "https://sunnah.com/hisn/107",
        "refAr": "رواه مسلم (٤/٢٠٩١)",
        "refEn": "Al-Bukhari, cf. Al-Asqalani, Fathul-Bari 7/71, Muslim 4/2091.",
        "countLabel": {
          "ar": "٣٣ ثم ٣٣ ثم ٣٤",
          "en": "33 then 33 then 34"
        }
      },
      {
        "id": "sleep-107",
        "ar": "اللّهُـمَّ رَبَّ السّمـواتِ السَّبْـعِ وَرَبَّ العَـرْشِ العَظـيم رَبَّنـا وَرَبَّ كُـلِّ شَـيء فالِـقَ الحَـبِّ وَالنَّـوى وَمُـنَزِّلَ التَّـوْراةِ وَالإنْجـيل والفُـرْقان أَعـوذُ بِـكَ مِن شَـرِّ كُـلِّ شَـيءٍ أَنْـتَ آخِـذٌ بِنـاصِـيَتِه اللّهُـمَّ أَنْـتَ الأوَّلُ فَلَـيسَ قَبْـلَكَ شَيء وَأَنْـتَ الآخِـرُ فَلَـيسَ بَعْـدَكَ شَيء وَأَنْـتَ الظّـاهِـرُ فَلَـيْسَ فَـوْقَـكَ شَيء وَأَنْـتَ الْبـاطِـنُ فَلَـيْسَ دونَـكَ شَيء اقـْضِ عَنّـا الـدَّيْـنَ وَأَغْـنِنـا مِنَ الفَـقْر",
        "count": 1,
        "src": "https://sunnah.com/hisn/108",
        "refAr": "رواه مسلم (٤/٢٠٨٤)",
        "refEn": "1 The Scripture that was revealed to 'Isa (Jesus). 2 See Qur'an Al-'Alaq 96:15, where seizure by the forelock preceeds being cast into Hell. (Translator) 3 Muslim 4/2084."
      },
      {
        "id": "sleep-108",
        "ar": "الْحَمْدُ لِلَّهِ الَّذِي أَطْعَمَنَا وَسَقَانَا، وَكَفَانَا، وَآوَانَا، فَكَمْ مِمَّنْ لاَ كَافِيَ لَهُ وَلاَ مُؤْوِيَ",
        "count": 1,
        "src": "https://sunnah.com/hisn/109",
        "refAr": "رواه مسلم (٤/٢٠٨٥)",
        "refEn": "Muslim 4/2085."
      },
      {
        "id": "sleep-109",
        "ar": "اللّهُـمَّ عالِـمَ الغَـيْبِ وَالشّـهادَةِ فاطِـرَ السّماواتِ وَالأرْضِ رَبَّ كـلِّ شَـيءٍ وَمَليـكَه أَشْهَـدُ أَنْ لا إِلـهَ إِلاّ أَنْت أَعـوذُ بِكَ مِن شَـرِّ نَفْسـي وَمِن شَـرِّ الشَّيْـطانِ وَشِـرْكِه وَأَنْ أَقْتَـرِفَ عَلـى نَفْسـي سوءاً أَوْ أَجُـرَّهُ إِلـى مُسْـلِم",
        "count": 1,
        "src": "https://sunnah.com/hisn/110",
        "refAr": "رواه أبو داود (٤/٣١٧)، والترمذي (٣/١٤٢)",
        "refEn": "Abu Dawud 4/317. See also Al-Albani, SahihAt-Tirmidhi 3/142."
      },
      {
        "id": "sleep-111",
        "ar": "اللّهُـمَّ أَسْـلَمْتُ نَفْـسي إِلَـيْكَ، وَفَوَّضْـتُ أَمْـري إِلَـيْكَ، وَوَجَّـهْتُ وَجْـهي إِلَـيْكَ، وَأَلْـجَـاْتُ ظَهـري إِلَـيْكَ، رَغْبَـةً وَرَهْـبَةً إِلَـيْكَ، لا مَلْجَـأَ وَلا مَنْـجـا مِنْـكَ إِلاّ إِلَـيْكَ، آمَنْـتُ بِكِتـابِكَ الّـذي أَنْزَلْـتَ وَبِنَبِـيِّـكَ الّـذي أَرْسَلْـت",
        "count": 1,
        "src": "https://sunnah.com/hisn/112",
        "refAr": "رواه مسلم (٤/٢٠٨١)",
        "refEn": "1 \"Before you go to bed perform ablutions as you would for prayer, then lie down on your right side and say. . . \" The Prophet (ﷺ) said: \"Whoever says this and dies in his sleep, has died in a state of the natural monotheism (Fitrah).\" Al-Bukhari, cf. Al-Asqalani, Fathul-Bari 11/113, Muslim 4/2081."
      }
    ]
  },
  {
    "id": "home",
    "titleAr": "الخروج من المنزل والدخول إليه",
    "titleEn": "Leaving & entering home",
    "items": [
      {
        "id": "home-16",
        "ar": "بِسْمِ اللهِ ، تَوَكَّلْـتُ عَلى اللهِ وَلا حَوْلَ وَلا قُـوَّةَ إِلاّ بِالله",
        "count": 1,
        "src": "https://sunnah.com/hisn/16",
        "refAr": "رواه أبو داود (٤/٣٢٥)، والترمذي (٥/٤٩٠)، والترمذي (٣/١٥١)",
        "refEn": "Abu Dawud 4/325, At-Tirmidhi 5/490. See also Al-Albani, Sahih At-Tirmidhi 3/151"
      },
      {
        "id": "home-17",
        "ar": "اللّهُـمَّ إِنِّـي أَعـوذُ بِكَ أَنْ أَضِـلَّ أَوْ أُضَـل ، أَوْ أَزِلَّ أَوْ أُزَل ، أَوْ أَظْلِـمَ أَوْ أَُظْلَـم ، أَوْ أَجْهَلَ أَوْ يُـجْهَلَ عَلَـيّ",
        "count": 1,
        "src": "https://sunnah.com/hisn/17",
        "refAr": "رواه الترمذي (٣/١٥٢)، وابن ماجه (٢/٣٣٦)",
        "refEn": "Abu Dawud, Ibn Majah, An-Nasa'i, At-Tirmidhi. See also Al-Albani, Sahih At-Tirmidhi 3/152 and Sahih Ibn Majah 2/336"
      },
      {
        "id": "home-18",
        "ar": "بِسْـمِ اللهِ وَلَجْنـا، وَبِسْـمِ اللهِ خَـرَجْنـا، وَعَلـى رَبِّنـا تَوَكّلْـن (ثم ليسلم على أهله.)",
        "count": 1,
        "src": "https://sunnah.com/hisn/18",
        "refAr": "رواه أبو داود (٤/٣٢٥)",
        "refEn": "Abu Dawud 4/325. Muslim {Hadith no. 2018) says that one should mention the Name of Allah when entering the home and when beginning to eat; and that the devil, hearing this, says: \"There is no shelter for us here tonight and no food.\""
      }
    ]
  },
  {
    "id": "mosque",
    "titleAr": "الذهاب إلى المسجد ودخوله والخروج منه",
    "titleEn": "The mosque",
    "items": [
      {
        "id": "mosque-19",
        "ar": "اللّهُـمَّ اجْعَـلْ فِي قَلْبـي نُوراً ، وَفي لِسَـانِي نُوراً، وَفِي سَمْعِي نُوراً, وَفِي بَصَرِيِ نُوراً, وَمِنْ فََوْقِي نُوراً , وَ مِنْ تَحْتِي نُوراً, وَ عَنْ يَمِينيِ نُوراَ, وعَنْ شِمَالِي نُوراً, وَمْن أَماَمِي نُوراً, وَمِنْ خَلْفيِ نُوراَ, واجْعَلْ فِي نَفْسِي نُوراً, وأَعْظِمْ لِي نُوراً, وَعظِّمْ لِي نُوراً, وَاجْعَلْ لِي نُوراً, واجْعَلنِي نُوراً, أللَّهُمَّ أَعْطِنِي نُوراً, واجْعَلْ فِي عَصَبِي نُوراً, وَفِي لَحْمِي نُوراً, وَفِي دَمِي نُوراً وَفِي شَعْرِي نُوراً, وفِي بَشَرِي نُوراً (أَللَّهُمَّ اجِعَلْ لِي نُوراً فِي قّبْرِي وَ نُوراَ فِي عِظاَمِي) (وَزِدْنِي نُوراً, وَزِدْنِي نُوراَ , وَزِدْنِي نُوراً) (وَهَبْ لِي نُوراً عَلَى نُوراً )",
        "count": 1,
        "src": "https://sunnah.com/hisn/19",
        "refAr": "رواه البخاري (١١/١١٦)، ومسلم (١/٥٢٦)",
        "refEn": "1 Up to this point was reported by Al-Bukhari 11 / 116 (Hadith no. 6316) and by Muslim 1/526, 529-530 (Hadithno. 763)."
      },
      {
        "id": "mosque-20",
        "ar": "أَعوذُ باللهِ العَظيـم وَبِوَجْهِـهِ الكَرِيـم وَسُلْطـانِه القَديـم مِنَ الشّيْـطانِ الرَّجـيم، [ بِسْـمِ الله، وَالصَّلاةُ وَالسَّلامُ عَلى رَسولِ الله]، اللّهُـمَّ افْتَـحْ لي أَبْوابَ رَحْمَتـِك",
        "count": 1,
        "src": "https://sunnah.com/hisn/20",
        "refAr": "رواه أبو داود (١/١٢٦)، ومسلم (١/٤٩٤)، وابن ماجه (١/١٢٨)",
        "refEn": "1. Abu Dawud and Al-Albani, Sahihul-Jdmi' As-Saghir (Hadithno. 4591). 2. Ibn As-Sunni (Hadith no. 88), graded good by Al-Albani. 3. Abu Dawud 1/126, see also Al-Albani, Sahihul-Jami'As-Saghir 1/528. 4. Muslim 1/494. There is also a report in Sunan Ibn Majah on the authority of Fatimah (RA), : \"O Allah, forgive me my sins and open for me the doors of Your mercy.\" It was graded authentic by Al-Albani due to supporting Ahadith. See Sahih Ibn Majah 1/128-9."
      },
      {
        "id": "mosque-21",
        "ar": "بِسمِ الله وَالصّلاةُ وَالسّلامُ عَلى رَسولِ الله، اللّهُـمَّ إِنّـي أَسْأَلُكَ مِـنْ فَضْـلِك، اللّهُـمَّ اعصِمْنـي مِنَ الشَّيْـطانِ الرَّجـيم",
        "count": 1,
        "src": "https://sunnah.com/hisn/21",
        "refAr": "رواه أبو داود (١/١٢٦)، ومسلم (١/٤٩٤)، وابن ماجه (١/١٢٨)",
        "refEn": "ibid."
      }
    ]
  },
  {
    "id": "food",
    "titleAr": "الطعام والشراب",
    "titleEn": "Eating & drinking",
    "items": [
      {
        "id": "food-178",
        "ar": "إِذَا أَكَلَ أَحَدُكُمْ طَعَاماً فَلْيَقُلْ بِسْمِ اللَّهِ، فَإِنْ نَسِيَ فِي أَوَّلِهِ فَلْيَقُلْ بسمِ اللَّهِ فِي أَوَّلِهِ وَآخِرِهِ",
        "count": 1,
        "src": "https://sunnah.com/hisn/179",
        "refAr": "رواه أبو داود (٣/٣٤٧)، والترمذي (٤/٢٨٨)، والترمذي (٢/١٦٧)",
        "refEn": "Abu Dawud 3/347, At-Tirmidhi 4/288. See Al- Albani's Sahih At-Tirmidhi 2/167."
      },
      {
        "id": "food-179",
        "ar": "مَنْ أَطْعَمَهُ اللَّهُ الطَّعَامَ فَلْيَقُلْ: \"اللَّهُمَّ بَارِكْ لَنَا فِيهِ وَأَطْعِمْنَا خَيْراً مِنْهُ\"،\nوَمَنْ سَقَاهُ اللَّهُ لَبَناً فَلْيَقُلْ \"اللَّهُمَّ بَارِكْ لَنَا فِيهِ وَزِدْنَا مِنْهُ\"",
        "count": 1,
        "src": "https://sunnah.com/hisn/180",
        "refAr": "رواه الترمذي (٥/٥٠٦)، والترمذي (٣/١٥٨)",
        "refEn": "At-Tirmidhi 5/506. See also Al-Albani, Sahih At-Tirmidhi 3/158."
      },
      {
        "id": "food-180",
        "ar": "الْحَمْـدُ للهِ الَّذي أَطْعَمَنـي هـذا وَرَزَقَنـيهِ مِنْ غَـيْرِ حَوْلٍ مِنِّي وَلا قُوَّة",
        "count": 1,
        "src": "https://sunnah.com/hisn/181",
        "refAr": "رواه الترمذي (٣/١٥٩)",
        "refEn": "At-Tirmidhi, Abu Dawud, and Ibn Majah. See also Al-Albani, Sahih At-Tirmidhi 3/159."
      },
      {
        "id": "food-181",
        "ar": "الْحَمْـدُ للهِ حَمْـداً كَثـيراً طَيِّـباً مُبـارَكاً فيه، غَيْرَ مَكْفِيٍّ وَلا مُوَدَّعٍ وَلا مُسْتَغْـنىً عَنْـهُ رَبَّـنا",
        "count": 1,
        "src": "https://sunnah.com/hisn/182",
        "refAr": "رواه البخاري (٦/٢١٤)، والترمذي (٥/٥٠٧)",
        "refEn": "Al-Bukhari 6/214, At-Tirmidhi 5/507."
      }
    ]
  },
  {
    "id": "travel",
    "titleAr": "السفر",
    "titleEn": "Travel",
    "items": [
      {
        "id": "travel-207",
        "ar": "\"اللَّهُ أَكْبَرُ، اللَّهُ أَكْبَرُ، اللَّهُ أَكْبَرُ، ﴿سُبْحَانَ الَّذِي سَخَّرَ لَنَا هَذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ * وَإِنَّا إِلَى رَبِّنَا لَمُنقَلِبُونَ﴾ اللَّهُمَّ إِنّا نَسْأَلُكَ فِي سَفَرِنَا هَذَا البِرَّ وَالتَّقْوَى، وَمِنَ الْعَمَلِ مَا تَرْضَى، اللَّهُمَّ هَوِّنْ عَلَيْنَا سَفَرَنَا هَذَا وَاطْوِ عَنَّا بُعْدَهُ، اللَّهُمَّ أَنْتَ الصَّاحِبُ فِي السَّفَرِ، وَالْخَليفَةُ فِي الْأَهْلِ، اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنْ وَعْثَاءِ السَّفَرِ، وَكَآبَةِ الْمَنْظَرِ، وَسُوءِ الْمُنْقَلَبِ فِي الْمَالِ وَالْأَهْلِ\"، وإذا رَجَعَ قَالَهُنَّ وَزَادَ فِيهِنَّ: \"آيِبُونَ، تائِبُونَ، عَابِدُونَ، لِرَبِّنَا حَامِدُونَ\".",
        "count": 1,
        "src": "https://sunnah.com/hisn/208",
        "refAr": "رواه مسلم (٢/٩٧٨)",
        "refEn": "Muslim 2/978."
      },
      {
        "id": "travel-208",
        "ar": "أللّـهُمَّ رَبَّ السَّـمواتِ السّـبْعِ وَما أَظْلَلَـن، وَرَبَّ الأَراضيـنَ السّـبْعِ وَما أقْلَلْـن، وَرَبَّ الشَّيـاطينِ وَما أَضْلَلْـن، وَرَبَّ الرِّياحِ وَما ذَرَيْـن، أَسْـأَلُـكَ خَيْـرَ هذهِ الْقَـرْيَةِ وَخَيْـرَ أَهْلِـها، وَخَيْـرَ ما فيها، وَأَعـوذُ بِكَ مِنْ شَـرِّها وَشَـرِّ أَهْلِـها، وَشَـرِّ ما فيها",
        "count": 1,
        "src": "https://sunnah.com/hisn/209",
        "refAr": "رواه الحاكم، وابن السني، والنسائي",
        "refEn": "Al-Hakim who graded it authentic and Ath-Tfaahabi agreed 2/100, and Ibn As-Sunni (no. 524). Al-Hafidh graded it good in his checking of Al-'Athkdr 5/154. Ibn Baz said in Tuhfatul-'Akhydr p. 37, that An-Nasa'i recorded it with a good chain of narration."
      },
      {
        "id": "travel-209",
        "ar": "لا إلهَ إلاّ اللّه وحدَهُ لا شريكَ لهُ، لهُ المُلْـكُ ولهُ الحَمْـد، يُحْيـي وَيُميـتُ وَهُوَ حَيٌّ لا يَمـوت، بِيَـدِهِ الْخَـيْرُ وَهوَ على كلّ شيءٍ قدير",
        "count": 1,
        "src": "https://sunnah.com/hisn/210",
        "refAr": "رواه الترمذي (٥/٢٩١)، والحاكم (١/٥٣٨)، وابن ماجه (٢/٢١)، والترمذي (٣/١٥٢)",
        "refEn": "At-Tirmidhi 5/291, and Al-Hakim 1/538. Al-Albani graded it good in Sahih Ibn Majah 2/21 and Sahih At-Tirmidhi 3/152."
      }
    ]
  },
  {
    "id": "distress",
    "titleAr": "الهمّ والكرب والحزن",
    "titleEn": "Distress & anxiety",
    "items": [
      {
        "id": "distress-120",
        "ar": "اللّهُـمَّ إِنِّي عَبْـدُكَ ابْنُ عَبْـدِكَ ابْنُ أَمَتِـكَ نَاصِيَتِي بِيَـدِكَ مَاضٍ فِيَّ حُكْمُكَ عَدْلٌ فِيَّ قَضَاؤكَ أَسْأَلُـكَ بِكُلِّ اسْمٍ هُوَ لَكَ سَمَّـيْتَ بِهِ نَفْسَكَ أِوْ أَنْزَلْتَـهُ فِي كِتَابِكَ أَوْ عَلَّمْـتَهُ أَحَداً مِنْ خَلْقِـكَ أَوِ اسْتَـأْثَرْتَ بِهِ فِي عِلْمِ الغَيْـبِ عِنْـدَكَ أَنْ تَجْـعَلَ القُرْآنَ رَبِيـعَ قَلْبِـي وَنورَ صَـدْرِي وجَلَاءَ حُـزْنِي وذَهَابَ هَمِّـي",
        "count": 1,
        "src": "https://sunnah.com/hisn/121",
        "refAr": "رواه أحمد (١/٣٩١)",
        "refEn": "Ahmad 1/391, and Al-Albani graded it authentic."
      },
      {
        "id": "distress-121",
        "ar": "اللّهُـمَّ إِنِّي أَعْوذُ بِكَ مِنَ الهَـمِّ وَ الْحُـزْنِ، والعًجْـزِ والكَسَلِ والبُخْـلِ والجُـبْنِ، وضَلْـعِ الـدَّيْنِ وغَلَبَـةِ الرِّجال",
        "count": 1,
        "src": "https://sunnah.com/hisn/122",
        "refAr": "رواه البخاري (٧/١٥٨)",
        "refEn": "Al-Bukhari 7/158. See also Al-Asqalani, Fathul-Bari 11/173."
      },
      {
        "id": "distress-122",
        "ar": "لَا إلَهَ إِلَّا اللَّهُ الْعَظـيمُ الْحَلِـيمْ، لَا إِلَهَ إِلَّا اللَّهُ رَبُّ العَـرْشِ العَظِيـمِ، لَا إِلَـهَ إِلَّا اللَّهْ رَبُّ السَّمَـوّاتِ ورّبُّ الأَرْضِ ورَبُّ العَرْشِ الكَـريم",
        "count": 1,
        "src": "https://sunnah.com/hisn/123",
        "refAr": "رواه البخاري (٨/١٥٤)، ومسلم (٤/٢٠٩٢)",
        "refEn": "Al-Bukhari 8/154, Muslim 4/2092"
      },
      {
        "id": "distress-123",
        "ar": "اللّهُـمَّ رَحْمَتَـكَ أَرْجـو فَلا تَكِلـني إِلى نَفْـسي طَـرْفَةَ عَـيْن، وَأَصْلِـحْ لي شَأْنـي كُلَّـه لَا إِلَهَ إِلَّا أنْـت",
        "count": 1,
        "src": "https://sunnah.com/hisn/124",
        "refAr": "رواه أبو داود (٤/٣٢٤)، وأحمد (٥/٤٢)، وأبو داود (٣/٩٥٩)",
        "refEn": "Abu Dawud 4/324, Ahmad 5/42. Al-Albani graded it as good in Sahih Abu Dawud 3/959."
      },
      {
        "id": "distress-124",
        "ar": "لَا إِلَهَ إِلَّا أنْـت سُـبْحانَكَ إِنِّي كُنْـتُ مِنَ الظّـالِميـن",
        "count": 1,
        "src": "https://sunnah.com/hisn/125",
        "refAr": "رواه الترمذي (٥/٥٢٩)، والترمذي (٣/١٦٨)",
        "refEn": "At-Tirmidhi 5/529. Al-Hakim declared it authentic and Ath-Thahabi agreed with him 1/ 505. See also Al-Albani, Sahih At-Tirmidhi 3/168."
      },
      {
        "id": "distress-125",
        "ar": "اللهُ اللهُ رَبِّي لا أُشْـرِكُ بِهِ شَيْـئاً",
        "count": 1,
        "src": "https://sunnah.com/hisn/126",
        "refAr": "رواه أبو داود (٢/٨٧)",
        "refEn": "Abu Dawud 2/87. See also Al-Albani, Sahih Ibn Mdjah 2/335."
      }
    ]
  },
  {
    "id": "daily",
    "titleAr": "أذكار متفرّقة",
    "titleEn": "Everyday adhkar",
    "items": [
      {
        "id": "daily-5",
        "ar": "الحمدُ للهِ الّذي كَساني هذا (الثّوب) وَرَزَقَنيه مِنْ غَـيـْرِ حَولٍ مِنّي وَلا قـوّة",
        "count": 1,
        "src": "https://sunnah.com/hisn/5",
        "refAr": "رواه البخاري، ومسلم، وأبو داود، وابن ماجه، والترمذي",
        "refEn": "Al-Bukhari, Muslim, Abu Dawud, Ibn Majah, At-Tirmidhi. See also 'Irwa'ul-Ghalil 7/47."
      },
      {
        "id": "daily-10",
        "ar": "(بِسْمِ الله) اللّهُـمَّ إِنِّـي أَعـوذُ بِـكَ مِـنَ الْخُـبْثِ وَالْخَبائِث",
        "count": 1,
        "src": "https://sunnah.com/hisn/10",
        "refAr": "رواه البخاري (١/٤٥)، ومسلم (١/٢٨٣)",
        "refEn": "Al-Bukhari 1/45, Muslim 1/283. The addition of Bismillah at its beginning was reported by Said bin Mansur. See Fathul-Bari 1/244"
      },
      {
        "id": "daily-11",
        "ar": "غُفْـرانَك",
        "count": 1,
        "src": "https://sunnah.com/hisn/11",
        "refAr": "رواه أبو داود، وابن ماجه، والترمذي، والنسائي",
        "refEn": "Abu Dawud, Ibn Majah and At-Tirmidhi. An-Nasa'i recorded it in 'Amalul-Yawm wal-Laylah. Also see the checking of Ibn Al-Qayyim's Zadul-Ma'ad, 2/387."
      },
      {
        "id": "daily-13",
        "ar": "أَشْهَدُ أَنْ لا إِلَـهَ إِلاّ اللهُ وَحْدَهُ لا شَريـكَ لَـهُ وَأَشْهَدُأَنَّ مُحَمّـداً عَبْـدُهُ وَرَسـولُـه",
        "count": 1,
        "src": "https://sunnah.com/hisn/13",
        "refAr": "رواه مسلم (١/٢٠٩)",
        "refEn": "Muslim 1/209."
      },
      {
        "id": "daily-188",
        "ar": "إِذَا عَطَسَ أَحَدُكُم فَلْيَقُلِ (الْحَمْدُ لِلَّهِ)،\nوَلْيَقُلْ لَهُ أَخُوهُ أَوْ صَاحِبُهُ: (يَرْحَمُكَ اللَّهُ)،\nفَإِذَا قَالَ لَهُ: (يَرحَمُكَ اللَّهُ)، فَلْيَقُلْ: (يَهْدِيكُمُ اللَّهُ وَيُصْلِحُ بَالَكُمْ)",
        "count": 1,
        "src": "https://sunnah.com/hisn/189",
        "refAr": "رواه البخاري (٧/١٢٥)",
        "refEn": "Al-Bukhari 7/125."
      },
      {
        "id": "daily-193",
        "ar": "أَعـوذُ بِاللهِ مِنَ الشَّيْـطانِ الرَّجيـم",
        "count": 1,
        "src": "https://sunnah.com/hisn/194",
        "refAr": "رواه البخاري (٧/٩٩)، ومسلم (٤/٢٠١٥)",
        "refEn": "Al-Bukhari 7/99, Muslim 4/2015."
      },
      {
        "id": "daily-195",
        "ar": "عن ابن عمر قال : كان يعد لرسول الله صلى الله عليه وسلم في المجلس الواحد مائة مرة من قبل أن يقوم \"رب اغفر لي وتب علي إنك أنت التواب الغفور\"",
        "count": 100,
        "src": "https://sunnah.com/hisn/196",
        "refAr": "رواه ابن ماجه (٢/٣٢١)، والترمذي (٣/١٥٣)",
        "refEn": "Sahih Ibn Majah 2/321. See also Al-Albani, Sahih At-Tirmidhi 3/153."
      }
    ]
  }
];

/** Flat lookup by id, built once. */
export const ADHKAR_BY_ID = (() => {
  const map = {};
  for (const group of ADHKAR_GROUPS) {
    for (const item of group.items) map[item.id] = { ...item, groupId: group.id };
  }
  return map;
})();

export const ADHKAR_TOTAL = ADHKAR_GROUPS.reduce((n, g) => n + g.items.length, 0);
