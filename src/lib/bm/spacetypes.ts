// Space types: the final classification of every room is one space type of ASHRAE 62.1 (ventilation of buildings) or
// ASHRAE 170 (health care), or "not an occupied space" (stairs, lifts, shafts, tanks, plant, parking, outdoors).
// The names people write on drawings (alternatives, short forms, misspellings, plurals) only lead to a type; they are
// never a type themselves. A name that leads nowhere is "to confirm" with the nearest types as suggestions.
//
// The type names follow the occupancy categories and functions of the two standards as commonly published. They have not
// been checked word for word against an edition, and no ventilation value is stored here: both need the licensed tables.
//
// Matching, per name: letters and digits are normalised, short forms are expanded (by context: "ST-01" is a stair,
// "STR." a store, "OR" an operating room only in a hospital), each word is compared with the words of every alternative
// (same word, plural, start of the word, one or two letters wrong) and the best covered alternative wins. Longer
// alternatives beat single words ("staff lounge" over "lounge"), and the last word of a name weighs more than the others.
export type Standard = '62.1' | '170' | 'none';
export type BuildingUse = 'healthcare' | 'residential' | 'general';
export interface SpaceType { id: string; std: Standard; label: string; cats: string[]; names: string[]; use?: BuildingUse }   // cats: internal categories it covers (the first is the default); use: offered by name only in that kind of building

type Row = [id: string, label: string, cats: string, names: string, use?: BuildingUse];
const rows = (std: Standard, l: Row[]): SpaceType[] => l.map(([id, label, cats, names, use]) => ({ id, std, label, cats: cats.split(' '), names: names.split(',').map((x) => x.trim()).filter(Boolean), ...(use ? { use } : {}) }));

export const SPACE_TYPES: SpaceType[] = [
  // ---------------- ASHRAE 170: health care (used first when the building is a health care building) ----------------
  ...rows('170', [
    // inpatient nursing
    ['170-patient', 'Patient room', 'healthcare bedroom', 'patient room, patient bedroom, single bed room, double bed room, private bed room, bed room, bedroom, ward, inpatient room, patient, cubicle, patient bay, bed bay, ldrp suite, vip room, private room, isolation bed, observation room', 'healthcare'],
    ['170-aii', 'Airborne infection isolation (AII) room', 'healthcare', 'isolation room, isolation, airborne infection isolation, aii room, negative pressure room, treatment isolation room, infectious isolation'],
    ['170-aii-ante', 'AII anteroom', 'lobby', 'ante room, anteroom, ante, isolation anteroom, air lock gowning, gowning, gowning room, gown', 'healthcare'],
    ['170-pe', 'Protective environment (PE) room', 'healthcare', 'protective environment, positive pressure room, bone marrow transplant, immunocompromised'],
    ['170-pe-ante', 'PE anteroom', 'lobby', 'protective environment anteroom'],
    ['170-newborn', 'Newborn nursery suite', 'healthcare', 'nursery, newborn nursery, baby room, neonatal nursery, well baby nursery, infant room', 'healthcare'],
    ['170-nourish', 'Nourishment area or room', 'kitchen', 'nourishment, nourishment room, pantry, ward pantry, patient pantry, feeding formula, formula room, feeding, milk kitchen, floor pantry', 'healthcare'],
    ['170-toilet', 'Toilet room', 'toilet', 'patient toilet, patient bathroom, toilet room, toilet, patient wc, accessible toilet, handicap toilet, patient toilet and change', 'healthcare'],
    ['170-corridor', 'Patient corridor', 'circulation', 'patient corridor, ward corridor, corridor, corridor patient, stretcher alcove, stretcher, wheelchair stretcher, patient toilet corridor, passage, patient transfer, stretcher bay', 'healthcare'],
    ['170-bath', 'Bathing room', 'toilet', 'bathing, bathing room, patient shower, assisted bath, bathroom patient', 'healthcare'],
    // surgery and critical care
    ['170-or', 'Operating room', 'healthcare', 'operating room, operating theatre, operating theater, operating, surgery room, surgical theatre, surgical suite, ot, hybrid operating room, operation theatre, operation room, c section room'],
    ['170-delivery', 'Delivery room (Caesarean)', 'healthcare', 'c section, caesarean, cesarean, delivery room, delivery, caesarean section'],
    ['170-cysto', 'Operating or surgical cystoscopic room', 'healthcare', 'cystoscopy, cysto, cystoscopic room, urology procedure'],
    ['170-substerile', 'Substerile service area', 'laundry', 'substerile, sub sterile, scrub, scrub area, scrub up, scrub room', 'healthcare'],
    ['170-recovery', 'Recovery room', 'healthcare', 'recovery, recovery room, pacu, post anesthesia, post anaesthesia care, prep recovery, preparation recovery, day surgery recovery, day surgery preparation, day surgery, patient holding, patient hold, preparation area, preoperative, pre op, post op, holding bay patient, induction, induction room'],
    ['170-critical', 'Critical and intensive care', 'healthcare', 'icu, intensive care, ccu, icu ccu, critical care, micu, sicu, picu, cardiac care, coronary care, hdu, high dependency, isolation icu, burn unit'],
    ['170-intermediate', 'Intermediate care', 'healthcare', 'intermediate care, step down unit'],
    ['170-nicu', 'Newborn intensive care', 'healthcare', 'nicu, neonatal intensive care, scbu, special care baby unit, newborn intensive care'],
    ['170-ldr', 'Labor/delivery/recovery (LDR)', 'healthcare', 'ldr, labor room, labour room, labor, labour, labor delivery recovery, birthing room, birthing'],
    ['170-ldrp', 'Labor/delivery/recovery/postpartum (LDRP)', 'healthcare', 'ldrp, postpartum, post partum'],
    ['170-trauma', 'Trauma room (crisis or shock)', 'healthcare', 'trauma, trauma room, resuscitation, resuscitation room, shock room, crash room, crisis room'],
    ['170-gas', 'Medical/anesthesia gas storage', 'mechanical storage', 'medical gas, medical gas manifold, medical gas manifold room, medical gas store, anesthesia gas storage, anaesthesia gas, oxygen store, gas cylinder, cylinder store, oxygen manifold'],
    ['170-laser', 'Laser eye room', 'healthcare', 'laser eye, lasik, laser room, eye laser'],
    ['170-procedure', 'Procedure room', 'healthcare', 'procedure room, procedure, orthopedic procedure room, cast room, plaster room, minor procedure, minor surgery, minor ot, utility room cast, anesthesia work, anesthesia workroom, biopsy room, suture room, pain clinic procedure'],
    // emergency
    ['170-er-exam', 'Emergency department exam/treatment room', 'healthcare', 'emergency treatment, emergency exam, emergency room, emergency department, emergency, casualty, emergency bay, acute treatment, ems, ambulance reception'],
    ['170-er-wait', 'ER waiting rooms', 'lobby', 'emergency waiting, er waiting'],
    ['170-triage', 'Triage', 'healthcare', 'triage, triage room, vital signs, vitals, fast track'],
    ['170-er-decon', 'ER decontamination', 'laundry', 'patient decontamination, decontamination shower, emergency decontamination, chemical decontamination'],
    // imaging
    ['170-xray', 'X-ray (diagnostic and treatment)', 'healthcare', 'x ray, xray, radiography, radiology, x ray room, ct scan, ct, ct room, mri, mri room, mri scan, fluoroscopy, mammography, mammo, bone density, dexa, opg, imaging, diagnostic imaging, class 1 imaging, pet ct, pet scan, magnet room, scan room, scanner room, linear accelerator, linac, radiotherapy, brachytherapy'],
    ['170-cath', 'X-ray (surgery, critical care and catheterization)', 'healthcare', 'cath lab, catheterization, catheterisation, catheterization laboratory, angiography, angio, interventional radiology, electrophysiology lab, class 2 imaging, class 3 imaging'],
    ['170-rad-wait', 'Radiology waiting rooms', 'lobby', 'radiology waiting, imaging waiting, x ray waiting'],
    ['170-dark', 'Darkroom', 'healthcare', 'dark room, darkroom, film processing'],
    // diagnostic and treatment
    ['170-exam', 'General examination room', 'healthcare', 'examination room, examination, exam, exam room, consultation examination, consultation, consulting room, consult, consultation room, clinic, clinic room, outpatient clinic, assessment, assessment room, exam assessment, dermatology, cardiology, ophthalmology, urology, pediatric, paediatric, gynecology, gynaecology, obstetric, ent, ear nose throat, internal medicine, internal medical, family medicine, family medical, surgical clinic, orthopedic, orthopaedic, neurology, nephrology, endocrinology, psychiatry, ultrasound, ultra sound, ultrasound room, echo, echocardiography, ecg, eeg, emg, audiology, audiometry, optometry, vaccination, immunization, screening room, well baby clinic, antenatal, ivf clinic'],
    ['170-special', 'Special examination room', 'healthcare', 'special examination, stress test, treadmill, stress test room, pulmonary function, sleep study, sleep lab, lithotripsy, electro diagnostic'],
    ['170-dental', 'Dental treatment', 'healthcare', 'dental, dental clinic, dentist, dental operatory, dental surgery, dental treatment, orthodontic, dental chair, hygienist'],
    ['170-treatment', 'Treatment room', 'healthcare', 'treatment room, treatment, dressing room wound, injection room, wound care, iv therapy, infusion, chemotherapy, chemo, treatment bay, blood collection, blood specimen collection, specimen collection, phlebotomy, blood draw, sample collection, blood donation, electro therapy clinic'],
    ['170-broncho', 'Bronchoscopy, sputum collection and pentamidine administration', 'healthcare', 'bronchoscopy, sputum, sputum collection, pentamidine'],
    ['170-endo', 'Gastrointestinal endoscopy procedure room', 'healthcare', 'endoscopy, gastroscopy, colonoscopy, endoscopy room, gastrointestinal endoscopy, gi lab'],
    ['170-scope', 'Endoscope cleaning', 'laundry', 'scope wash, endoscope cleaning, endoscope reprocessing, scope cleaning, scope processing'],
    ['170-dialysis', 'Dialysis treatment area', 'healthcare', 'dialysis, dialysis treatment, dialysis treatment unit, hemodialysis, haemodialysis, dialysis isolation, dialysis station, dialysis treatment isolation unit'],
    ['170-dialyzer', 'Dialyzer reprocessing room', 'laundry', 'dialyzer reprocessing, dialyser reprocessing'],
    ['170-pt', 'Physical therapy', 'healthcare assembly', 'physiotherapy, physical therapy, therapy, electrotherapy, diathermy, traction, treatment diathermy, treatment traction, treatment ultrasound laser, male gym, female gym, rehabilitation, rehab, therapy gym, gym', 'healthcare'],
    ['170-ot', 'Occupational therapy', 'healthcare', 'occupational therapy, speech therapy, activity therapy'],
    ['170-hydro', 'Hydrotherapy', 'healthcare', 'hydrotherapy, therapy pool, hydro therapy'],
    ['170-hotlab', 'Nuclear medicine hot lab', 'healthcare', 'hot lab, radiopharmacy, hot laboratory'],
    ['170-nuclear', 'Nuclear medicine treatment room', 'healthcare', 'nuclear medicine, nuclear medicine treatment, gamma camera'],
    // laboratories, body holding, pharmacy
    ['170-lab', 'Laboratory work area, general', 'healthcare classroom', 'laboratory, lab, core lab, core laboratory, clinical laboratory, medical laboratory, hematology, haematology, blood bank, specimen preparation, preparation specimen, specimen, chemistry laboratory, pcr, pcr preparation, molecular laboratory, central laboratory', 'healthcare'],
    ['170-lab-bact', 'Laboratory, bacteriology', 'healthcare', 'bacteriology, bacteriologist, bacteriology laboratory'],
    ['170-lab-micro', 'Laboratory, microbiology', 'healthcare', 'microbiology, microbiology laboratory, virology, tb laboratory, mycology'],
    ['170-lab-bio', 'Laboratory, biochemistry', 'healthcare', 'biochemistry, biochemistry laboratory'],
    ['170-lab-cyto', 'Laboratory, cytology', 'healthcare', 'cytology, cytology laboratory'],
    ['170-lab-histo', 'Laboratory, histology', 'healthcare', 'histology, histopathology, histology laboratory'],
    ['170-lab-path', 'Laboratory, pathology', 'healthcare', 'pathology, pathology laboratory, grossing, grossing room'],
    ['170-lab-sero', 'Laboratory, serology', 'healthcare', 'serology, serology laboratory, immunology'],
    ['170-lab-glass', 'Laboratory, glasswashing', 'laundry', 'glass washing, glasswash, glassware washing'],
    ['170-lab-ster', 'Laboratory, sterilizing', 'laundry', 'laboratory sterilizing, autoclave, autoclave room'],
    ['170-body', 'Nonrefrigerated body-holding room', 'healthcare', 'body holding, body wash, body washing, morgue, mortuary, body viewing, family viewing, body preparation, dead body'],
    ['170-autopsy', 'Autopsy room', 'healthcare', 'autopsy, autopsy room, post mortem, postmortem, necropsy'],
    ['170-pharmacy', 'Pharmacy', 'healthcare retail', 'pharmacy, dispensary, dispensing pharmacy, opd pharmacy, inpatient pharmacy, outpatient pharmacy, pharmacy store, pharmacy bulk, store pharmacy bulk, store narcotic, narcotic, laminar flow workroom, iv room, iv preparation, medication room, medication, meds, drug store, clean room pharmacy, distribution pick up counter, office pharmacy, dispensing pharmacy ward', 'healthcare'],
    // sterile processing
    ['170-cssd-clean', 'Sterile processing: clean assembly/workroom', 'laundry', 'packing sterilizing, packing, assembly and packing, clean assembly, sterilization, sterilizing, sterilising, cssd, sterile processing, sterile dispatch, sterile services, pack room, prep and pack, tssu', 'healthcare'],
    ['170-cssd-dirty', 'Sterile processing: decontamination room', 'laundry', 'decontamination, decontamination room, wash disinfect, washing disinfection, disinfection, cssd dirty, instrument wash, dirty receiving, clean used equipment, equipment cleaning, equipment wash', 'healthcare'],
    ['170-cssd-store', 'Sterile processing: sterile storage', 'storage', 'sterile store, sterile storage, sterile supply, clean supply, clean material, sterile goods'],
    ['170-cssd-equip', 'Sterilizer equipment room', 'mechanical', 'sterilizer equipment, steriliser equipment, sterilizer plant, sterilizer service'],
    // support and service
    ['170-clean', 'Clean workroom or clean holding', 'laundry', 'clean utility, clean utility medication, clean workroom, clean holding, clean room utility, consumable, consumables store, consumables, clean preparation'],
    ['170-soiled', 'Soiled workroom or soiled holding', 'laundry', 'dirty utility, soiled utility, soiled utility holding room, soiled workroom, soiled holding, sluice, sluice room, soiled collection, disposal, disposal room, soiled room, bedpan, bed pan, bedpan room, waste holding, waste hold, medical waste, clinical waste, biohazard, infectious waste, medical waste refrigerator room', 'healthcare'],
    ['170-hazard', 'Hazardous material storage', 'storage', 'hazardous material, hazmat, hazardous store, chemical store, chemical room, detergent chemical store, flammable store', 'healthcare'],
    ['170-janitor', "Janitor's closet", 'storage', 'janitor, janitor closet, janitor room, cleaner, cleaner room, cleaning room, housekeeping, housekeeping closet, housekeeping room, jc, mop room, mop sink', 'healthcare'],
    ['170-laundry', 'Laundry, general', 'laundry', 'laundry, laundry room, drying and folding, drying folding, washing ironing, ironing, sewing, mending, folding, drying, sorting and washing', 'healthcare'],
    ['170-linen-clean', 'Clean linen storage', 'storage', 'clean linen, clean linen store, linen store, linen storage, linen, linen room, sewing and clean linen store, clean linen store and dispatch, uniform store, linen trolley', 'healthcare'],
    ['170-linen-dirty', 'Soiled linen sorting and storage', 'laundry', 'soiled linen, dirty linen, dirty linen store, soiled linen sorting, dirty linen store trolley wash, linen sorting', 'healthcare'],
    ['170-chute', 'Linen and trash chute room', 'storage', 'linen chute, trash chute, garbage chute, garbage collection, chute room, waste room, garbage room, waste, garbage, trash room, refuse, garbage collection for general waste, general waste, bin washing room, bin store, disinfection garbage room, recycling', 'healthcare'],
    ['170-food', 'Food preparation center', 'kitchen', 'kitchen, main kitchen, food preparation, cooking area, cooking, cook, meat preparation, chicken preparation, fish preparation, vegetable preparation, vegetable wash, cold and salad preparation, salad preparation, bakery, pastry, bakery pastry, tray assembly, diet kitchen, dietary, dietary kitchen, catering, butchery, food assembly', 'healthcare'],
    ['170-ware', 'Warewashing', 'kitchen', 'dish and pot wash, dish wash, pot wash, dishwashing, dishwasher, warewashing, scullery, cart wash, trolley wash, tray return, utensil wash, trolley bay', 'healthcare'],
    ['170-diet-store', 'Dietary storage', 'cold storage', 'dry store food, food store, dry store, dietary storage, food storage, cold room, cold store, freezer, walk in cooler, walk in freezer, meat walk in freezer, meat walk in cooler, chicken walk in cooler, chicken walk in freezer, vegetable walk in cooler, bakery pastry walk in cooler, tray assembly walk in cooler, refrigerator, chiller store, provision store', 'healthcare'],
    ['170-resident', 'Resident room', 'bedroom', 'resident room, nursing home room, long term care room'],
    ['170-resident-day', 'Resident gathering, activity or dining', 'dining', 'resident dining, resident lounge, activity room resident, resident day room'],
  ]),
  // ---------------- ASHRAE 62.1: occupancy categories and exhaust categories ----------------
  ...rows('62.1', [
    // general and office
    ['62-break', 'Break rooms', 'office dining', 'break room, breakroom, staff lounge, staff room, staff rest, staff rest room, rest area, employee lounge, staff break, staff common room, staff base lounge, personnel lounge, doctor lounge, physician lounge, nurse lounge, teachers lounge, teacher room, drivers room, driver room, staff canteen lounge, staff, mess room, recreation room staff, crew room'],
    ['62-coffee', 'Coffee stations', 'kitchen', 'coffee station, coffee, coffee point, tea point, tea room, tea, tea kitchen, tea station, beverage station, water station, brew point, hub'],
    ['62-meeting', 'Conference/meeting', 'meeting', 'meeting room, meeting, conference room, conference, board room, boardroom, seminar room, seminar, training room, training, huddle, huddle room, interview room, discussion room, briefing room, treatment conference, war room, collaboration, family meeting, quiet room meeting, majlis office, counselling, counseling, focus room, phone booth'],
    ['62-corridor', 'Corridors', 'circulation lobby', 'corridor, passage, passageway, hallway, circulation, service corridor, internal service corridor, walkway, link bridge, link, gallery corridor, alcove, hall, fire lobby, smoke lobby, air lock, airlock, vestibule, lobby service, service lobby, lift lobby service, draft lobby, buffer, equipment alcove, back of house, boh, back of house corridor, access corridor, travelator'],
    ['62-liquid-store', 'Occupiable storage rooms for liquids or gels', 'storage', 'liquid storage, paint store, oil store, gel store, liquid store'],
    ['62-dry-store', 'Occupiable storage rooms for dry materials', 'storage', 'store, storage, store room, storeroom, storage room, general store, archive, file room, filing, filing room, record room, records, medical records, equipment store, equipment storage, equipment, equipment room store, furniture store, closet, wardrobe, dressing, walk in closet, dressing room, supply, supplies, bulk supplies, housekeeping bulk supplies, housekeeping supply storage, housekeeping store, bulk items, bulk store, spare parts, cage, tool store, tool crib, luggage, luggage room, baggage room, lost and found, mep storage, cart holding, cart storage, trolley store, trolley, wheelchair store, pram store, stationery, bicycle store, bike store, tenant store, utility store, linen cupboard, shoe room, safe room, strong room, evidence room, dry store, consumable store, cupboard, holding'],
    ['62-office', 'Office space', 'office', 'office, bacteriologist, pathologist, microbiologist, pharmacist office, open office, open plan office, private office, manager, manager office, director, medical director, hospital director, administration, admin, admin office, workstation, work station, work area, work room, workroom, team work, team workroom, team work clerical, clerical, supervisor, head nurse, head nurse office, doctor office, doctor, doctor on call, on call room, on call, management office, purchase office, medical office, security, security room, security office, guard, guard room, guard house, cashier, accounts, accounting, finance, hr, human resources, secretary, executive, ceo, chairman, general manager, gm office, assistant, radiologist, therapist, chief therapist, engineer, engineer bio medical, engineering office, maintenance area, maintenance, maintenance office, insurance, registration, admission, patient admission discharge, discharge, report room, reporting, reading room radiology, dispatch, dispatch office, dispatch schedule workstation, study, home office, studio office, cubicle office, copy area, business center, business centre, hot desk, coworking, control office, pcr specialist, specialist, specialist office, consultant office, researcher, staff base, x ray control, control, medic, anesthesia office, icu security access, security access, it office, library office, nurse office, matron, social worker, dietician, dietitian, concierge office, police, customs, immigration, fire command center, fire command centre, fire control room, fcc, command center, sales office, leasing office, property management, facility management, estate office, post office, mail room, mailroom'],
    ['62-nurse', 'Office space (nurse station)', 'healthcare office', 'nurse station, nurse base, nursing station, nurses station, ns, nurse, staff base, staff base nurse, staff station'],
    ['62-reception', 'Reception areas', 'lobby', 'reception, reception area, reception desk, front desk, information desk, information, help desk, enquiry, opd reception, customer service, service desk, check in, concierge, ticket counter, ticketing'],
    ['62-phone', 'Telephone/data entry', 'office', 'call center, call centre, data entry, telephone operator, operator room, switchboard, contact centre, pabx'],
    ['62-entry-lobby', 'Main entry lobbies', 'lobby atrium', 'main lobby, atrium lobby patient admission discharge, entrance lobby, entrance hall, entrance, main entrance, entry lobby, entry, entry hall, atrium lobby, atrium, arrival, arrival hall, arrival lobby, foyer, double height lobby'],
    // food
    ['62-bar', 'Bars, cocktail lounges', 'dining', 'bar, cocktail lounge, pub, lounge bar, shisha lounge, cigar lounge, wine bar, pool bar, juice bar'],
    ['62-cafeteria', 'Cafeteria/fast-food dining', 'dining', 'cafeteria, canteen, food court, staff dining, service staff dining, mess hall, fast food, cafe, coffee shop, dining hall, lunch room, snack bar, servery dining, service counter dining'],
    ['62-restaurant', 'Restaurant dining rooms', 'dining', 'restaurant, restaurant dining, dining, dining area, dining room, breakfast, breakfast area, all day dining, banquet dining, buffet'],
    ['62-kitchen', 'Kitchen (cooking)', 'kitchen', 'kitchen, main kitchen, commercial kitchen, cooking, cooking area, food preparation, preparation kitchen, meat preparation, chicken preparation, fish preparation, vegetable preparation, vegetable wash, salad preparation, bakery, pastry, bakery pastry, butchery, hot kitchen, cold kitchen, show kitchen, chef, catering kitchen, food production, dish wash, pot wash, dish and pot wash, scullery, servery, pantry, tray assembly, preparation'],
    ['62-kitchenette', 'Kitchenettes', 'kitchen', 'kitchenette, pantry, office pantry, mini kitchen, tea pantry'],
    ['62-res-kitchen', 'Residential kitchens', 'kitchen', 'kitchen, kitchenette, pantry, dirty kitchen, show kitchen, wet kitchen, dry kitchen, scullery', 'residential'],
    // education
    ['62-daycare', 'Daycare (through age 4)', 'classroom', 'daycare, day care, creche, nursery school, childcare, child care, toddler room, nursery'],
    ['62-daycare-sick', 'Daycare sickroom', 'classroom', 'daycare sickroom, sick bay, sick room'],
    ['62-class-5', 'Classrooms (ages 5 to 8)', 'classroom', 'kindergarten, kg classroom, primary classroom, kg, grade 1, grade 2, grade 3'],
    ['62-class-9', 'Classrooms (age 9 plus)', 'classroom', 'classroom, class room, class, secondary classroom, tutorial, tutorial room, teaching room, study room, teaching space'],
    ['62-lecture', 'Lecture classroom', 'classroom', 'lecture room, lecture classroom, lecture'],
    ['62-lecture-hall', 'Lecture hall (fixed seats)', 'classroom assembly', 'lecture hall, lecture theatre, lecture theater'],
    ['62-art', 'Art classroom', 'classroom', 'art room, art classroom, art studio, craft room, pottery'],
    ['62-sci', 'Science laboratories', 'classroom', 'science laboratory, science lab, physics lab, chemistry lab, biology lab, school laboratory'],
    ['62-uni-lab', 'University/college laboratories', 'classroom', 'university laboratory, research laboratory, research lab, laboratory, lab, testing laboratory, wet lab'],
    ['62-shop-class', 'Wood/metal shop', 'classroom', 'wood shop, metal shop, woodwork, metalwork, carpentry, wood workshop, metal workshop, technology workshop'],
    ['62-comp-lab', 'Computer lab', 'classroom', 'computer lab, computer laboratory, computer classroom, ict room, ict lab'],
    ['62-media', 'Media center', 'classroom', 'media center, media centre, resource center, learning center, learning resource'],
    ['62-music', 'Music/theater/dance', 'classroom assembly', 'music room, music, dance studio, drama, dance room, rehearsal, ballet, music studio'],
    ['62-multiuse', 'Multiuse assembly', 'assembly', 'multi use hall, school hall, multiuse, activity hall, activity room, multi purpose room school'],
    // hotels, dwellings
    ['62-barracks', 'Barracks sleeping areas', 'bedroom', 'barracks, dormitory, dorm, bunk room, bunk, labour accommodation, staff accommodation, sleeping quarters'],
    ['62-hotel-room', 'Bedroom/living room', 'bedroom living', 'guest room, guestroom, hotel room, hotel suite, suite, guest suite, king room, twin room, double room, deluxe room, junior suite, presidential suite, hotel bedroom, serviced apartment room, guest bedroom'],
    ['62-dwelling', 'Dwelling unit', 'living bedroom lobby circulation', 'dining, dining room, dining area, bedroom, bed room, master bedroom, living room, living, family room, family, sitting room, sitting, family living, living dining, living kitchen, living dining kitchen, majlis, dining living, maid room, maid, bedroom laundry, bedroom laundry room, driver bedroom, nanny room, kids bedroom, guest bedroom villa, den, tv room, media room, great room, apartment, flat, penthouse, villa, studio, foyer, foyer corridor, master, primary bedroom, lounge, family lounge, salon, play room kids, home cinema, study bedroom, nook, home office'],
    ['62-common-corr', 'Common corridors', 'circulation lobby', 'common corridor, corridor, circulation, lift lobby, elevator lobby, lobby, service corridor, passage, hallway, fire lobby, service lobby', 'residential'],
    ['62-laundry-unit', 'Laundry rooms within dwelling units', 'laundry', 'laundry room, laundry, utility room, utility, washing machine, drying room, washer dryer', 'residential'],
    ['62-laundry-central', 'Laundry rooms, central', 'laundry', 'laundry, laundry room, central laundry, main laundry, ironing, valet laundry, linen processing, drying and folding, folding, sorting and washing, drying, washing, sewing, utility, utility room, housekeeping laundry, mud room'],
    ['62-prefunction', 'Lobbies/prefunction', 'lobby', 'prefunction, pre function, hotel lobby, lobby lounge, lounge, waiting lounge, vip lounge, executive lounge, sky lounge, residents lounge, club lounge, guest lounge, break out, breakout area, break out area, business lounge, majlis lounge'],
    ['62-multipurpose', 'Multipurpose assembly', 'assembly', 'multi purpose hall, multipurpose hall, multi purpose, multipurpose, multipurpose room, ballroom, banquet hall, banquet, function hall, function room, event hall, event space, wedding hall, community hall, party room, clubhouse, club house, exhibition hall'],
    // public assembly
    ['62-auditorium', 'Auditorium seating area', 'assembly', 'auditorium, theatre, theater, cinema, concert hall, screening, movie theater, auditorium seating, cineplex, cinema hall'],
    ['62-worship', 'Places of religious worship', 'prayer', 'prayer room, prayer, prayer hall, mosque, musalla, musallah, chapel, church, temple, male prayer, female prayer, imam, worship, quiet room, meditation room'],
    ['62-court', 'Courtrooms', 'assembly', 'courtroom, court room, hearing room, tribunal'],
    ['62-legislative', 'Legislative chambers', 'assembly', 'legislative chamber, council chamber, parliament'],
    ['62-library', 'Libraries', 'classroom', 'library, reading room, book stack, reading area'],
    ['62-lobby', 'Lobbies', 'lobby', 'lobby, lift lobby, elevator lobby, service lift lobby, waiting area, waiting, waiting room, waiting hall, waiting male, waiting female, family waiting, opd waiting, icu waiting, sub waiting, subwaiting, queue, queuing, public lobby, patient lift lobby, patient service lift lobby, gathering area, lift hall, visitor waiting, valet parking waiting, waiting lobby'],
    ['62-museum', 'Museums/galleries', 'assembly', 'museum, gallery, art gallery, exhibition, display area, exhibit'],
    ['62-museum-child', "Museums (children's)", 'assembly', 'children museum, discovery center'],
    // miscellaneous
    ['62-bank', 'Banks or bank lobbies', 'retail', 'bank, bank lobby, bank hall, atm, atm lobby, banking hall, exchange'],
    ['62-vault', 'Bank vaults/safe deposit', 'storage', 'vault, bank vault, safe deposit, cash room, strong room bank'],
    ['62-computer', 'Computer (not printing)', 'server', 'server, server room, data room, data center, data centre, computer room, it room, it, bms, bms room, bms control it room, control room, cctv, cctv room, communication room, network room, hub room, mdf, idf, ser, data hall, computer technician, computer, noc, security control room, av room, audio visual, ups room, ups'],
    ['62-tel', 'Telephone closets', 'server electrical', 'telephone room, telephone closet, maintel, telecom room, telecom, telephone, telecommunication, patient telephone, gsm room, gsm, low current room, elv room, elv, das room, main telephone, intercom room, etisalat, du room'],
    ['62-cold', 'Freezer and refrigerated spaces', 'cold', 'freezer, cold room, cold store, cold storage, walk in cooler, walk in freezer, refrigerated, refrigerator room, chiller store, walk in chiller, body fridge, body refrigerator, mortuary fridge, medical waste refrigerator, waste refrigerator room, waste cold room, garbage cold room, blast chiller, thawing room, flower room'],
    ['62-mfg', 'Manufacturing (hazardous materials not used)', 'warehouse', 'manufacturing, production, production area, factory, workshop, work shop, engineering workshop, workshop bio medical, bio medical workshop, equipment cleaning workshop, assembly line, assembly shop, fabrication, mechanical workshop, repair workshop, biomedical'],
    ['62-mfg-haz', 'Manufacturing (hazardous materials used)', 'warehouse', 'hazardous manufacturing, chemical process, chemical plant, plating'],
    ['62-pharmacy', 'Pharmacy (prep. area)', 'retail healthcare', 'pharmacy, drug store, dispensary, pharmacy preparation'],
    ['62-photo', 'Photo studios', 'assembly', 'photo studio, photography, photo lab'],
    ['62-shipping', 'Shipping/receiving', 'warehouse', 'receiving, loading, loading bay, loading dock, loading area, shipping, delivery bay, receiving deboxing, deboxing, equipment receiving area, goods in, unloading, dock, drop off goods, receiving area, goods receiving'],
    ['62-sorting', 'Sorting, packing, light assembly', 'warehouse', 'sorting, packing, packaging, light assembly, material management, distribution, pick up counter, distribution counter, assembly area, parcel room, post sorting'],
    ['62-transport', 'Transportation waiting', 'lobby', 'departure lounge, gate lounge, platform, station concourse, concourse, bus waiting, baggage claim, boarding gate, metro station'],
    ['62-warehouse', 'Warehouses', 'warehouse', 'warehouse, depot, material warehouse, warehouse general medical, distribution center, hangar, bulk warehouse, high bay'],
    // outpatient care in buildings that are not health care buildings
    ['62-gen-exam', 'General examination room', 'healthcare', 'clinic, examination room, exam room, first aid, first aid room, nurse room, medical room, doctor room, consultation room, treatment room, school clinic, infirmary, patient room'],
    ['62-dental', 'Dental operatory', 'healthcare', 'dental clinic, dental, dentist'],
    ['62-birth', 'Birthing room', 'healthcare', 'birthing room, birthing'],
    ['62-imaging', 'Class 1 imaging rooms', 'healthcare', 'x ray, ultrasound, imaging room, mri, ct scan'],
    ['62-pt-ex', 'Physical therapy exercise area', 'healthcare', 'physiotherapy, physical therapy, rehabilitation gym'],
    ['62-pt-ind', 'Physical therapy individual room', 'healthcare', 'therapy room, massage, massage room, spa treatment, spa treatment room, treatment spa, spa'],
    ['62-pt-pool', 'Physical therapeutic pool area', 'healthcare', 'therapeutic pool, hydrotherapy pool'],
    ['62-prosthetic', 'Prosthetics and orthotics room', 'healthcare', 'prosthetic, orthotic, prosthetics and orthotics'],
    ['62-psy-consult', 'Psychiatric consultation room', 'healthcare', 'psychiatric consultation, psychologist, psychology'],
    ['62-psy-exam', 'Psychiatric examination room', 'healthcare', 'psychiatric examination, psychiatric'],
    ['62-psy-group', 'Psychiatric group room', 'healthcare', 'group therapy, psychiatric group'],
    ['62-psy-seclusion', 'Psychiatric seclusion room', 'healthcare', 'seclusion, seclusion room, padded room'],
    ['62-speech', 'Speech therapy room', 'healthcare', 'speech therapy, speech'],
    ['62-urgent', 'Urgent care treatment room', 'healthcare', 'urgent care, urgent treatment'],
    // animals
    ['62-vet-exam', 'Animal exam room (veterinary office)', 'healthcare', 'veterinary, vet clinic, animal exam, veterinary clinic, animal clinic'],
    ['62-vet-or', 'Animal operating rooms', 'healthcare', 'animal operating, animal surgery'],
    ['62-vet-img', 'Animal imaging (MRI/CT/PET)', 'healthcare', 'animal imaging'],
    ['62-vet-rec', 'Animal postoperative recovery room', 'healthcare', 'animal recovery'],
    ['62-vet-prep', 'Animal preparation rooms', 'healthcare', 'animal preparation'],
    ['62-vet-proc', 'Animal procedure room', 'healthcare', 'animal procedure'],
    ['62-vet-scrub', 'Animal surgery scrub', 'healthcare', 'animal scrub'],
    ['62-vet-large', 'Large-animal holding room', 'healthcare', 'stable, large animal, horse box, animal holding'],
    ['62-vet-necropsy', 'Necropsy', 'healthcare', 'animal necropsy'],
    ['62-vet-cage', 'Small-animal-cage room', 'healthcare', 'cage room, kennel, animal cage, cattery, vivarium, animal house'],
    // correctional
    ['62-cell', 'Cell', 'bedroom', 'prison cell, cell, detention, holding cell, detention room, custody cell'],
    ['62-dayroom', 'Dayroom', 'living', 'day room, dayroom, inmate day room'],
    ['62-guard', 'Guard stations', 'office', 'guard station, prison guard, custody desk'],
    ['62-booking', 'Booking/waiting', 'lobby', 'booking, inmate booking, prisoner booking'],
    // retail
    ['62-sales', 'Sales', 'retail', 'retail, shop, showroom, show room, boutique, sales, sales area, gift shop, store front, kiosk, outlet, retail unit, tenant, mini mart, convenience store, jewellery, book shop, souvenir, leasable area'],
    ['62-supermarket', 'Supermarket', 'retail', 'supermarket, hypermarket, grocery'],
    ['62-mall', 'Mall common areas', 'retail', 'mall, mall common, shopping arcade, mall concourse, galleria, arcade retail'],
    ['62-barber', 'Barbershop', 'retail', 'barber, barbershop, barber shop, gents salon'],
    ['62-beauty', 'Beauty and nail salons', 'retail', 'beauty salon, nail salon, hair salon, hairdresser, ladies salon, beauty, nail bar'],
    ['62-coin', 'Coin-operated laundries', 'laundry', 'coin laundry, laundromat, self service laundry'],
    ['62-pet', 'Pet shops (animal areas)', 'retail', 'pet shop, pet store, aquarium shop, pet grooming'],
    // sports and entertainment
    ['62-gym-play', 'Gym, sports arena (play area)', 'assembly', 'sports hall, arena, basketball, badminton, squash, squash court, tennis, sports arena, indoor court, gymnasium, padel, play area sports, climbing'],
    ['62-weights', 'Health club/weight room', 'assembly', 'gym, fitness, fitness center, fitness centre, fitness room, weight room, male gym, female gym, exercise room, cardio'],
    ['62-aerobics', 'Health club/aerobics room', 'assembly', 'aerobics, aerobic, yoga, yoga room, spinning, zumba, pilates'],
    ['62-pool', 'Swimming (pool and deck)', 'assembly', 'indoor pool, swimming pool, pool hall, pool, swimming, natatorium, jacuzzi, plunge pool, pool deck'],
    ['62-spectator', 'Spectator areas', 'assembly', 'spectator, grandstand, spectator area, tribune, bleachers'],
    ['62-disco', 'Disco/dance floors', 'assembly', 'disco, dance floor, night club, nightclub'],
    ['62-stage', 'Stages, studios', 'assembly', 'stage, tv studio, broadcast studio, recording studio, sound stage, back stage, backstage'],
    ['62-casino', 'Gambling casinos', 'assembly', 'casino, gaming floor'],
    ['62-arcade', 'Game arcades', 'assembly', 'game room, games room, arcade, video games, billiard, snooker, play room, kids play, kids play area, playroom, play area, kids club, children play'],
    ['62-bowling', 'Bowling alley (seating)', 'assembly', 'bowling, bowling alley'],
    // spaces with an exhaust requirement
    ['62-wc-public', 'Toilets, public', 'toilet', 'toilet, toilets, wc, restroom, washroom, lavatory, male toilet, female toilet, staff toilet, staff toilet male, staff toilet female, accessible toilet, disabled toilet, handicap toilet, gents, ladies, ablution, ablution area, wudu, water closet, men toilet, women toilet, toilet visitor male, toilet visitor female, male, female, cubicle toilet, hc toilet, prayer ablution, toilet staff day'],
    ['62-wc-private', 'Toilets, private', 'toilet', 'bathroom, bath, powder room, powder, en suite, ensuite, maid ensuite, maid bathroom, master bathroom, master bath, private toilet, guest toilet, half bath, maid toilet, ensuite bathroom, bath room'],
    ['62-shower', 'Shower rooms', 'toilet', 'shower, shower room, showers, steam room, sauna, staff shower, hammam'],
    ['62-locker', 'Locker rooms', 'toilet', 'locker, locker room, lockers, changing room, changing, change room, change, staff change, staff changing, staff changing male, staff changing female, staff locker, staff lock, male changing, female changing, male locker, female locker, change locker male, change locker female, patient change, mobile changing room, staff change toilet, dressing room staff'],
    ['62-janitor', 'Janitor closets, trash rooms, recycling', 'storage', 'janitor, janitor closet, janitor room, cleaner, cleaner room, cleaning room, housekeeping, housekeeping room, garbage, garbage room, garbage collection, trash, trash room, waste, waste room, recycling, refuse, refuse room, bin room, bin store, garbage chute, garbage chute waste room, chute room, disposal, waste truck yard, compactor, waste collection, bin washing room, garbage collection for general waste'],
    ['62-chem-store', 'Storage rooms, chemical', 'storage', 'chemical store, chemical storage, chemical room, detergent chemical store, flammable store, hazardous store, pool chemical'],
    ['62-copy', 'Copy, printing rooms', 'office', 'copy room, print room, printing, printing room, copy, printer, copy print, reprographic, photocopy'],
    ['62-dark', 'Darkrooms', 'healthcare', 'dark room, darkroom'],
    ['62-auto', 'Auto repair rooms', 'warehouse', 'auto repair, car service, garage workshop, car wash, vehicle service, vehicle workshop'],
    ['62-paint', 'Paint spray booths', 'warehouse', 'paint booth, spray booth, paint shop, painting'],
    ['62-soiled-laundry', 'Soiled laundry storage rooms', 'laundry', 'soiled linen, dirty linen, dirty laundry, soiled laundry'],
    ['62-refrig-mach', 'Refrigerating machinery rooms', 'mechanical', 'refrigerating machinery, refrigeration room, chiller plant, chiller plant room, chiller room, chiller, chillers, refrigeration plant, ets room, energy transfer station'],
    ['62-parking', 'Parking garages', 'parking', 'parking, car park, carpark, parking garage, garage, basement parking, parking area, ramp, drive way, driveway, valet parking, car lift lobby, parking level, drop off'],
  ]),
  // ---------------- not occupied: no space type of either standard ----------------
  ...rows('none', [
    ['none-stair', 'Stair', 'stair', 'stair, stairs, staircase, stairwell, fire stair, escape stair, exit stair, emergency stair, spiral stair, landing, escalator, service stair, smoke proof stair'],
    ['none-lift', 'Lift shaft', 'lift', 'lift, elevator, lift shaft, elevator shaft, lift well, service lift, passenger lift, fireman lift, fire lift, goods lift, freight elevator, car lift, bed lift, patient lift, lift pit, panoramic lift, hoist'],
    ['none-shaft', 'Shaft / riser', 'shaft', 'shaft, riser, duct, duct shaft, pipe shaft, mep shaft, mechanical shaft, electrical shaft, electrical riser, mechanical riser, plumbing shaft, service shaft, smoke shaft, fresh air shaft, ventilation shaft, exhaust shaft, air shaft, plenum, mep plenum, sand trap, sandtrap louver, dumb waiter, dumbwaiter, chute, garbage chute shaft, chase, service duct, light well, lightwell, pressurization shaft, fire fighting riser, chimney, flue, wet riser'],
    ['none-void', 'Void', 'void', 'void, open to below, open below, void below, lobby below, atrium below, atrium lobby below, void above, double height void, cavity, crawl space, interstitial, ceiling void, not accessible, inaccessible'],
    ['none-tank', 'Tank', 'tank', 'tank, water tank, fire tank, tank room, fire water tank, irrigation tank, sewage tank, septic tank, fuel tank, diesel tank, balance tank, grey water tank, holding tank, manhole, sump, sump pit, sewage pit, sand pit, domestic water tank, ground tank, roof tank, expansion tank, buffer tank, pit, oil tank, storage tank'],
    ['none-electrical', 'Electrical room', 'electrical', 'electrical room, electrical, electric room, electrical closet, main electrical, main electrical room, lv room, mv room, hv room, transformer, transformer room, substation, switchgear, switch room, generator, generator room, genset, battery room, battery, main battery, meter room, panel room, electrical store room, electrical panel, rmu, rmu room, mdb, smdb, distribution board, electrical cupboard, electrical meter, solar inverter, inverter room, ahu electrical, emergency power'],
    ['none-mechanical', 'Mechanical room', 'mechanical', 'mechanical room, mechanical, plant room, plant, ahu room, ahu, fcu, fan room, fan, pump room, pump, boiler, boiler room, compressor, compressor room, compressor pump room, vacuum pump room, vacuum pump, mep room, mep, hvac, hvac room, lift machine room, elevator machine room, machine room, fire pump, fire pump room, irrigation pump room, water pump, heat exchanger, heat exchange room, water treatment, water treatment room, water treatment plant, ro water treatment, ro plant, filtration, filter room, pool plant, pool pump, hot water, calorifier, water heater, water meter room, water meter, wmr, gas room, lpg room, gas meter, stp, sewage treatment, cooling tower, smoke fan, pressurization fan, ventilation room, valve room, foam room, fm200, gas suppression, plumbing room, service room, services, bms plant, air handling unit, air handling, exhaust fan, utility plant, pneumatic tube'],
    ['none-outdoor', 'Outdoor area', 'outdoor', 'balcony, terrace, patio, porch, veranda, verandah, courtyard, court yard, deck, loggia, yard, roof terrace, roof garden, garden, landscape, outdoor, outdoor area, open terrace, planter, planting, open yard, service yard, roof, external area, pergola, external terrace, play ground, playground, lawn, water feature, canopy, entrance porch, juliet balcony, outdoor seating, outdoor dining, bbq area, roof deck, open area'],
  ]),
  { id: 'tbc', std: 'none', label: 'To confirm', cats: ['other'], names: [] },
];
const BY = new Map(SPACE_TYPES.map((t) => [t.id, t] as const));
export const typeById = (id: string | undefined): SpaceType => BY.get(id || '') || BY.get('tbc')!;
export const typeLabel = (id: string | undefined): string => typeById(id).label;
export const isTypeId = (id: string | undefined): boolean => !!id && BY.has(id);
export const standardLabel = (t: SpaceType): string => (t.std === 'none' ? (t.id === 'tbc' ? '' : 'Not an occupied space') : 'ASHRAE ' + t.std);

// ---------- reading a name ----------
// short forms, as whole words. A value with several words is a phrase
const SHORT: Record<string, string> = {
  rm: 'room', rms: 'room', r0om: 'room', rooms: 'room', str: 'store', sto: 'store', stor: 'store', strg: 'store', stge: 'store', storge: 'store',
  tlt: 'toilet', tlts: 'toilet', toi: 'toilet', tol: 'toilet', tl: 'toilet', lt: 'toilet', gt: 'toilet', wcs: 'wc', lav: 'lavatory', pwd: 'powder', pwdr: 'powder', bth: 'bath', shwr: 'shower', shr: 'shower',
  cor: 'corridor', corr: 'corridor', corri: 'corridor', crd: 'corridor', cir: 'circulation', circ: 'circulation', lby: 'lobby', lob: 'lobby', vest: 'vestibule', ent: 'entrance', entr: 'entrance', psg: 'passage', lvl: 'level',
  off: 'office', ofc: 'office', offc: 'office', mgr: 'manager', mngr: 'manager', mgmt: 'management', dir: 'director', adm: 'administration', sec: 'security', supv: 'supervisor', asst: 'assistant', assist: 'assistant', ins: 'insurance', reg: 'registration', wrkst: 'workstation', wrkm: 'workroom', acc: 'accounts', hr: 'hr',
  mtg: 'meeting', conf: 'conference', trn: 'training', rec: 'reception', recep: 'reception', recp: 'reception', wtg: 'waiting', waitng: 'waiting', wait: 'waiting',
  kit: 'kitchen', ktn: 'kitchen', ktch: 'kitchen', pan: 'pantry', pty: 'pantry', din: 'dining', dng: 'dining', rest: 'restaurant', prep: 'preparation', prepar: 'preparation', veg: 'vegetable', brkfst: 'breakfast',
  liv: 'living', livi: 'living', lvg: 'living', lng: 'lounge', fam: 'family', br: 'bedroom', bdr: 'bedroom', bdrm: 'bedroom', bed: 'bedroom', mbr: 'master bedroom', gbr: 'guest bedroom', mstr: 'master', clo: 'closet', clos: 'closet', wic: 'walk in closet', wir: 'walk in closet', wd: 'wardrobe', dress: 'dressing',
  elec: 'electrical', elect: 'electrical', ele: 'electrical', elv: 'elv', tel: 'telephone', telec: 'telecom', comm: 'communication', comms: 'communication', mech: 'mechanical', plb: 'plumbing', equip: 'equipment', eqpt: 'equipment', eqpmt: 'equipment', eqp: 'equipment', eqmt: 'equipment', gen: 'generator', trafo: 'transformer', tx: 'transformer', maint: 'maintenance', compr: 'compressor', lmr: 'lift machine room', emr: 'elevator machine room', ac: 'hvac', vent: 'ventilation', vaccum: 'vacuum', batt: 'battery',
  jan: 'janitor', jc: 'janitor', hskp: 'housekeeping', hsk: 'housekeeping', hk: 'housekeeping', gar: 'garbage', garb: 'garbage', wst: 'waste', refreg: 'refrigerator', refrig: 'refrigerator', fridge: 'refrigerator', chm: 'chemical', chem: 'chemical', det: 'detergent', util: 'utility', ldry: 'laundry', lau: 'laundry', lndry: 'laundry', lin: 'linen', gr: 'garbage', gc: 'garbage chute', cw: 'cart wash', tw: 'trolley wash', boh: 'back of house', deco: 'decoration',
  lkr: 'locker', lkrs: 'locker', chg: 'change', chng: 'change', ch: 'change', chang: 'changing', m: 'male', f: 'female', gents: 'gents', stf: 'staff', stff: 'staff', stuff: 'staff',
  prk: 'parking', cp: 'car park', carpark: 'car park', wh: 'warehouse', whse: 'warehouse', recv: 'receiving', distrib: 'distribution', cntr: 'counter', eng: 'engineering', engr: 'engineer', lab: 'laboratory', labo: 'laboratory', cls: 'classroom', clsrm: 'classroom', lib: 'library', aud: 'auditorium', gr1: 'grade 1', terr: 'terrace', balc: 'balcony', stc: 'stair', strs: 'stair', staircas: 'stair', elev: 'elevator', es: 'electrical shaft', ds: 'duct shaft', ps: 'pipe shaft', sh: 'shaft', shft: 'shaft', otb: 'open to below', fhc: 'fire fighting riser', svc: 'service', serv: 'service', pass: 'passenger', swgr: 'switchgear', wm: 'washing machine', acove: 'alcove',
};
// short forms read this way only in a health care building
const HEALTH: Record<string, string> = {
  or: 'operating room', ot: 'operating theatre', er: 'emergency room', pt: 'patient', pat: 'patient', ns: 'nurse station', rn: 'nurse', cons: 'consultation', consult: 'consultation', exam: 'examination', dr: 'doctor', isol: 'isolation', iso: 'isolation', resusc: 'resuscitation', resus: 'resuscitation', decont: 'decontamination', decon: 'decontamination', disinfect: 'disinfection', meds: 'medication', med: 'medical', medc: 'medication', medic: 'medication', medici: 'medicine', phar: 'pharmacy', pharm: 'pharmacy', dispens: 'dispensing', ortho: 'orthopedic', anesth: 'anesthesia', anaesth: 'anesthesia', stretch: 'stretcher', spec: 'specimen', collect: 'collection', rec: 'recovery', cu: 'clean utility', du: 'dirty utility', sterile: 'sterile', steril: 'sterile', cl: 'clean linen', dl: 'dirty linen', wic: 'walk in cooler', wif: 'walk in freezer', hc: 'accessible', physio: 'physiotherapy', ent: 'ear nose throat', visit: 'visitor', trt: 'treatment', lf: 'laminar', mt: 'male toilet', ft: 'female toilet', law: 'laminar', flw: 'flow', rd: 'ro', gyn: 'gynecology', ob: 'obstetric', peds: 'pediatric', paed: 'pediatric', us: 'ultrasound', hold: 'hold', trolly: 'trolley', lmr: 'lift machine room', ctrl: 'control', hosp: 'hospital', amb: 'ambulance',
};
const STOP = new Set(['room', 'area', 'space', 'and', 'the', 'of', 'for', 'to', 'in', 'a', 'no', 'unit', 'zone', 'personnel', 'level', 'floor', 'building']);
const sing = (w: string) => (w.length > 3 && /[^sui]s$/.test(w) ? w.replace(/(ch|sh|x)es$/, '$1').replace(/ies$/, 'y').replace(/([^s])s$/, '$1') : w);
const letters = (s: string) => (s || '').toLowerCase().replace(/&/g, ' and ').replace(/['’]s?(?=\s|$)/g, '').replace(/['’]/g, '')
  .replace(/\b(?:[a-z]\.)+[a-z]\b\.?/g, (m) => m.replace(/\./g, '') + ' ')   // W.I.C. J.C. N.S.
  .replace(/\b([a-z])\.([a-z]{2,})/g, '$1 $2').replace(/[^a-z0-9]+/g, ' ').trim();

export interface ReadName { words: string[]; raw: string[] }
export function readName(name: string, use: BuildingUse = 'general'): ReadName {
  const src = letters(name).split(' ').filter(Boolean), out: string[] = [];
  const food = /\b(veg|vegetable|meat|chicken|fish|poultry|dairy|bakery|pastry|tray|food|salad)/.test(src.join(' '));
  for (let i = 0; i < src.length; i++) {
    let w = src[i]; const nx = src[i + 1] || '', num = /^\d/.test(nx);
    const m = /^([a-z]+?)(\d+)[a-z]?$/.exec(w); const stuck = !!m; if (m && !SHORT[w]) w = m[1];   // BR2, ST01
    if (/^\d+[a-z]?$/.test(w)) continue;
    if (w === 'st' || w === 's' && num) { out.push(num || stuck || src.length === 1 ? 'stair' : i ? 'store' : 'stair'); continue; }   // ST-01, EQPMT ST.
    if (w === 'cl') { out.push(...(/^(elec|ele|e|el|electrical)$/.test(src[i - 1] || '') ? ['closet'] : use === 'healthcare' && /^(st|sto|str|store|storage)/.test(nx) ? ['clean', 'linen'] : ['closet'])); continue; }
    if (w === 'e' && nx === 'cl' || w === 'el' && nx === 'cl') { out.push('electrical'); continue; }
    if (w === 'ecl') { out.push('electrical', 'closet'); continue; }
    if (w === 'x' && nx === 'ray') { out.push('x', 'ray'); i++; continue; }
    if (w === 'c' && nx === 'section') { out.push('caesarean'); i++; continue; }
    if (w === 'clo' && out.slice(-2).join(' ') === 'walk in') { out.push('closet'); continue; }
    if (w === 'wic' && food) { out.push('walk', 'in', 'cooler'); continue; }
    if (w === 'wif') { out.push('walk', 'in', 'freezer'); continue; }
    if (w === 'er') { out.push(...(use === 'healthcare' ? ['emergency', 'room'] : ['electrical', 'room'])); continue; }
    if (w === 'or' && use !== 'healthcare') continue;
    if (w === 's' && /^lobby/.test(nx)) { out.push('service'); continue; }
    if (w === 'rec' && use === 'healthcare' && !/surgery|prep|preparation/.test(src.slice(0, i).join(' '))) { out.push('reception'); continue; }
    if (w === 'bed' && /^(room|rm)$/.test(nx)) { out.push('bedroom'); i++; continue; }
    if (w === 'ff') { out.push('fire', 'fighting'); continue; }
    const h = use === 'healthcare' ? HEALTH[w] : undefined, e = h ?? SHORT[w];
    if (e) out.push(...e.split(' ')); else if (w.length > 1 || w === 'x') out.push(w);
  }
  return { words: out.map(sing), raw: src };
}

// how well one written word is one word of an alternative: 1 the same, less for a start of it or a misspelling, 0 no
const memo = new Map<string, number>();
function near(a: string, b: string): number {
  if (a === b) return 1;
  const k = a + '|' + b, c = memo.get(k); if (c !== undefined) return c;
  let v = 0;
  const la = a.length, lb = b.length;
  if (la >= 4 && b.startsWith(a) && la >= 0.4 * lb) v = 0.85;                                   // PHARMA, LIVI
  else if (lb >= 5 && a.startsWith(b) && la - lb <= 3) v = 0.85;
  else if (la >= 5 && lb >= 5 && Math.abs(la - lb) <= 2 && a[0] === b[0]) { const d = dist(a, b); if (d === 1 || (d === 2 && Math.min(la, lb) >= 7)) v = d === 1 ? 0.85 : 0.75; }
  if (memo.size > 200000) memo.clear(); memo.set(k, v); return v;
}
// edit distance with swapped neighbours counted once (TRAETMENT)
function dist(a: string, b: string): number {
  const D: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) D[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1; D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) D[i][j] = Math.min(D[i][j], D[i - 2][j - 2] + 1); }
  return D[a.length][b.length];
}

interface Alt { t: SpaceType; words: string[]; core: number }
const ALTS: Alt[] = SPACE_TYPES.flatMap((t) => t.names.map((n) => { const words = n.split(/\s+/).map(sing); return { t, words, core: words.filter((w) => !STOP.has(w)).length || words.length }; }));
const allowed = (t: SpaceType, use: BuildingUse) => t.std === 'none' || (t.std === '62.1' ? !t.use || t.use === use : use === 'healthcare');

export interface TypeMatch { type: SpaceType; score: number; word: string; alternatives: SpaceType[]; sure: boolean }
// the best type for a name. sure: false where it is only a suggestion (the room is then "to confirm")
// a building repeats the same names many times: each one is matched once
const seen = new Map<string, TypeMatch>();
export function matchType(name: string, use: BuildingUse = 'general'): TypeMatch {
  const k = use + '|' + name, had = seen.get(k); if (had) return had;
  const m = matchName(name, use); if (seen.size > 5000) seen.clear(); seen.set(k, m); return m;
}
function matchName(name: string, use: BuildingUse): TypeMatch {
  const none: TypeMatch = { type: typeById('tbc'), score: 0, word: '', alternatives: [], sure: false };
  const W = readName(name, use).words; if (!W.length) return none;
  const content = W.filter((w) => !STOP.has(w)), last = content[content.length - 1];
  const best = new Map<string, { t: SpaceType; s: number; w: string; exact: boolean }>();
  for (const A of ALTS) {
    if (!allowed(A.t, use)) continue;
    let sum = 0, exact = true, tail = 0, ok = true, pos = -1, order = true; const used = new Set<number>();
    for (const w of A.words) {
      let bi = -1, bv = 0; W.forEach((x, i) => { if (used.has(i)) return; const v = near(x, w); if (v > bv + 1e-9 || (v === bv && v > 0 && i > pos && bi <= pos)) { bv = v; bi = i; } });
      if (bi < 0) { if (STOP.has(w) && A.core < A.words.length && A.words.length > 1) { sum -= 0.05; continue; } ok = false; break; }
      used.add(bi); if (bi < pos) order = false; pos = bi; if (bv < 1) exact = false;
      if (!STOP.has(w)) { sum += bv; if (W[bi] === last) tail = 0.4; } else sum += 0.1;
    }
    if (!ok || !used.size) continue;
    const cover = A.core / Math.max(content.length, 1);
    // the health care table is read first in a health care building; a phrase out of order is a little weaker
    const s = sum + tail + 0.35 * Math.min(cover, 1) + (order ? 0.05 : 0) + (A.t.std === '170' ? 0.2 : 0) + (A.t.use === use && A.t.std !== '170' ? 0.2 : 0) + (A.t.id === '62-dwelling' ? (use === 'residential' ? 0.15 : -0.1) : 0);
    const k = A.t.id, o = best.get(k); if (!o || s > o.s) best.set(k, { t: A.t, s, w: A.words.join(' '), exact });
  }
  const R = [...best.values()].sort((a, b) => b.s - a.s); if (!R.length) return none;
  const top = R[0], alternatives = R.slice(1, 5).filter((x) => x.s >= 0.6 * top.s).map((x) => x.t);
  return { type: top.t, score: top.s, word: top.w, alternatives, sure: top.s >= 1 };
}

// what kind of building the room names describe: hospital names first, then dwellings
const H_WORDS = /\b(patient|icu|ccu|nurse|x ?ray|operating|c section|triage|dialysis|radiology|ward|resusc\w*|scrub|ldr|isol\w*|clean utility|dirty utility|consult\w*|treatment|sterili?\w*|pharm\w*|narcotic|medical|body wash|body fridge|grossing|bacteriolog\w*|endoscopy|pathology|microbiology|ultra ?sound|anesth\w*|opd|morgue|recovery|ct scan|exam|procedure)\b/;
const R_WORDS = /\b(bedroom|bed room|master|living|maid\w*|ensuite|en suite|powder|family room|majlis|br|mbr)\b/;
export function buildingUse(names: string[]): BuildingUse {
  const u = names.map(letters).filter(Boolean); const h = u.filter((n) => H_WORDS.test(n)), r = u.filter((n) => R_WORDS.test(n));
  if (new Set(h).size >= 4 && (h.length >= 0.05 * u.length || new Set(h).size >= 6) && h.length > r.length) return 'healthcare';
  return r.length >= 2 && r.length >= 0.15 * u.length ? 'residential' : 'general';
}
export const USE_LABEL: Record<BuildingUse, string> = { healthcare: 'Health care (ASHRAE 170, then 62.1)', residential: 'Residential (ASHRAE 62.1)', general: 'Other (ASHRAE 62.1)' };

// the type of a category chosen without a type (an older project, an AI reading): the best of that category for the name
const CAT_DEFAULT: Record<string, [general: string, health?: string, residential?: string]> = {
  lift: ['none-lift'], shaft: ['none-shaft'], void: ['none-void'], tank: ['none-tank'], stair: ['none-stair'], outdoor: ['none-outdoor'], electrical: ['none-electrical'], mechanical: ['none-mechanical'],
  atrium: ['62-entry-lobby'], toilet: ['62-wc-public', undefined, '62-wc-private'], cold: ['62-cold'], server: ['62-computer'], parking: ['62-parking'], warehouse: ['62-warehouse'], storage: ['62-dry-store'],
  laundry: ['62-laundry-central', '170-laundry', '62-laundry-unit'], meeting: ['62-meeting'], office: ['62-office'], kitchen: ['62-kitchen', '170-food'], dining: ['62-restaurant', '62-cafeteria', '62-dwelling'], retail: ['62-sales'],
  classroom: ['62-class-9'], healthcare: ['62-gen-exam', '170-exam'], assembly: ['62-multipurpose'], prayer: ['62-worship'], lobby: ['62-lobby'], circulation: ['62-corridor', undefined, '62-common-corr'], bedroom: ['62-dwelling', '170-patient'], living: ['62-dwelling', '62-lobby'],
};
export function typeOfCategory(category: string, name: string, use: BuildingUse): SpaceType {
  const m = matchType(name, use);
  for (const t of [m.type, ...m.alternatives]) if (t.cats.includes(category)) return t;
  const d = CAT_DEFAULT[category]; return typeById((use === 'healthcare' ? d?.[1] : use === 'residential' ? d?.[2] : undefined) || d?.[0]);
}

// the search of the type picker: only what matches the typed words, best first
export function searchTypes(q: string, use: BuildingUse, limit = 12): SpaceType[] {
  const t = letters(q); if (t.length < 2) return [];
  const words = t.split(' '), hit = (s: string) => words.every((w) => (' ' + letters(s)).includes(' ' + w));
  const m = matchType(q, use), out = [...(m.sure ? [m.type] : []), ...SPACE_TYPES.filter((x) => x.id !== 'tbc' && allowed(x, use) && hit(x.label)), ...(m.sure ? m.alternatives : [m.type, ...m.alternatives].filter((x) => x.id !== 'tbc')), ...SPACE_TYPES.filter((x) => allowed(x, use) && x.names.some(hit))];
  return [...new Set(out)].slice(0, limit);
}