// Learn section: writes learn/index.html and learn/data-center-cooling-roadmap/index.html from the content below.
// Usage: node tools/learn.js   (the sitemap and llms.txt follow automatically at the next npm run build; node tools/lesson-pdf.mjs refreshes the print editions)
// The roadmap text is written into the page (readable without JavaScript); learn/roadmap.js adds the side panel, search and connector lines.
const fs=require('fs'), path=require('path');
const ROOT=path.join(__dirname,'..','public'), B='https://www.oenergylab.com/';
const GA=`<!-- Analytics (GA4 + Vercel): production host only, see /shared/js/analytics.js -->
<script async src="/shared/js/analytics.js"></script>`;
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');

// links to our own tools and articles, used only where a step really uses them (paths from the roadmap page)
const L={
  plant:['Cooling Plant Selector','../../data-centers/cooling-plant/'],
  ride:['Ride-Through Tank','../../data-centers/ride-through-tank/'],
  rack:['Liquid Rack Cooling','../../data-centers/rack-cooling/'],
  hr:['Cooling towers vs adiabatic vs dry coolers','../../articles/cooling-towers-vs-adiabatic-vs-dry-coolers/'],
  peak:['Peak Shaving Tank','../../data-centers/peak-shaving-tank/'],
  co2:['Low-Carbon Cooling Selector','../../data-centers/low-carbon-cooling/'],
  mlc:['ASHRAE 90.4 MLC explained','../../articles/ashrae-90-4-mlc/'],
};

// type: 'sub' = design step, 'opt' = design option; badge: short neutral label
const ROADMAP=[
{id:'m1',dec:'Agree the design inputs with the owner / client.',title:'Basis of design and loads',
 sum:'Fix the design inputs first: every later step is sized and checked against them.',
   src:['Owner / client brief','IT vendor data and site climate data'],
   rules:['Confirm the IT load, rack density, climate, Tier and targets before any design.','Record every input and assumption in one place.','Get the owner / client to agree them.'],docs:['Basis of Design (BoD), agreed with the owner / client'],std:['ASHRAE 90.4','ASHRAE Thermal Guidelines','Uptime Institute Tier Standard'],
 left:[
  {id:'m1-l1',dec:'Confirm the IT load and how it is phased.',t:'IT load and phasing',type:'sub',sum:'IT load is the starting point. Calculate the total cooling load, then size equipment for site conditions, system temperatures, redundancy and vendor requirements.',
   src:['Owner / client brief: the critical IT load (kW or MW) and its phases'],
   rules:['Confirm the IT load with the owner / client before any sizing.','It feeds the cooling load (step 5), which sizes the equipment together with the other inputs.','Size for the full build-out and add equipment in phases.'],docs:['IT load schedule, agreed with the owner / client'],std:['ASHRAE 90.4 (annualized MLC, edition adopted for the project)','ASHRAE IT Equipment Power Trends']},
  {id:'m1-l2',dec:'Decide which racks are air-cooled and which are liquid-cooled.',warn:'Any kW ranges are screening examples only; confirm with the IT vendor data.',t:'Rack density',type:'sub',sum:'Rack kW can help narrow the options, but it does not decide the cooling method by itself. Confirm the choice using rack airflow, the air / liquid heat split, the layout and IT-vendor limits. Any ranges shown are screening examples only.',
   src:['IT vendor data: maximum rack power, airflow per rack and the air / liquid split'],
   rules:['Up to about 10–15 kW per rack: air with containment (initial screening range; validate against the rack and equipment data).','About 15–50 kW: in-row coolers or rear-door heat exchangers (initial screening range; validate against the rack and equipment data).','Liquid-cooled platforms (AI / GPU): direct-to-chip liquid plus air for the rest, as the IT vendor specifies.'],docs:['Rack density map with the air / liquid split'],std:['ASHRAE IT Equipment Power Trends','ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers']},
  {id:'m1-l3',dec:'Set the design weather conditions and the free-cooling potential.',t:'Site climate and free cooling',type:'sub',sum:'The site climate sets the design temperatures and how many hours a year the plant can free cool.',
   src:['ASHRAE climatic design data for the nearest station','An hourly weather year (TMY / TMYx)'],
   rules:['Use the ASHRAE extreme and 0.4% dry-bulb and wet-bulb values for sizing.','Count free-cooling hours over the full year (8,760 h).','Check water availability before choosing evaporative equipment.'],docs:['Design conditions and annual free-cooling hours'],std:['ASHRAE Handbook — Fundamentals'],link:'plant'},
 ],
 right:[
  {id:'m1-r1',dec:'Confirm the Tier (or Rated level) the project adopts.',warn:'Uptime Tier and TIA Rated are separate systems; use the one the project adopts.',t:'Redundancy and Tier level',type:'sub',sum:'The owner / client selects the Tier. It sets how many spare units the cooling plant has, how many distribution paths, and whether cooling must continue through a power cut.',
   src:['Owner / client brief: the required Tier or availability','Operator or insurer requirements'],
   rules:['Tier I, basic capacity: no redundant capacity components; planned work needs a shutdown.','Tier II, redundant capacity components (for example N+1) on a single distribution path; work on the path still needs a shutdown.','Tier III, concurrently maintainable: redundant components and independent distribution paths, so every component and path can be taken out for planned work without affecting the IT.','Tier IV, fault tolerant: a single failure of any component or path does not affect the IT; systems are separated (compartmentalised) and cooling is continuous.','ANSI/TIA-942 uses its own Rated-1 to Rated-4 levels: similar four-level resilience ideas, but a separate rating system. Use the exact definitions of the system the project adopts; one does not certify the other.'],docs:['Redundancy schematic built for the selected Tier: duty and spare units, distribution paths and isolation valves'],std:['Uptime Institute Tier Standard: Topology (current edition)','ANSI/TIA-942 (adopted edition)']},
  {id:'m1-r2',dec:'Set the air and liquid supply temperatures.',t:'Air and liquid temperature limits',type:'sub',sum:'The allowed air and liquid temperatures set the chilled-water temperatures: warmer means more efficient.',
   src:['IT vendor data: allowable inlet temperature and coolant class'],
   rules:['Air: 18–27 °C is the ASHRAE recommended server-inlet range, not the full allowable range for every device; final limits, including moisture, come from the IT vendor and the applicable ASHRAE class.','Liquid: ASHRAE W classes set the facility-water supply temperature. The rack-loop (TCS) supply is warmer by the CDU heat-exchanger approach, so the two are not the same number.','Keep liquid supply above the room dew point.'],docs:['Supply temperature schedule'],std:['ASHRAE Thermal Guidelines (5th ed.)','ASHRAE liquid cooling W classes']},
  {id:'m1-r3',dec:'Agree the energy, water and MLC targets.',t:'Energy and water targets',type:'sub',sum:'Energy and water targets guide every equipment choice and are checked at the end.',
   src:['Owner / client targets','Local energy code'],
   rules:['PUE = facility energy ÷ IT energy.','WUE = site water (litres) ÷ IT energy (kWh).','Calculate the annualized MLC with the method and load points of the ASHRAE 90.4 edition and addenda adopted for the project.'],docs:['Annual energy and water estimate'],std:['ISO/IEC 30134-2 (PUE)','ISO/IEC 30134-9 (WUE)','ASHRAE 90.4'],link:'mlc'},
 ]},

{id:'m2',dec:'Choose the air cooling units and the air strategy.',title:'Air cooling: distribution and containment',scope:'air',leftLabel:'Cooling units',rightLabel:'Air paths (supply and return)',
 sum:'How the air is cooled in the data hall and how it travels: cold air to the racks, hot air back to the coolers.',
   src:['Step 1: IT load, rack density and air / liquid split','Rack layout from the owner / IT team'],
   rules:['Choose the cooling unit by rack density: room, row or rack level.','Choose one air strategy: how cold air is supplied and how hot air returns.','Contain one aisle and seal every gap.'],docs:['Air distribution and containment layout'],std:['ASHRAE Design Considerations for Datacom Equipment Centers','EU Code of Conduct for Data Centres'],
 left:[
  {id:'m2-l1',dec:'Decide where room-level CRAH / CRAC units are used.',warn:'kW ranges are screening examples; validate against the rack and equipment data.',t:'CRAH / CRAC units (room level)',type:'opt',sum:'A CRAH (computer room air handler) is a cabinet with a chilled-water coil and fans; a CRAC (computer room air conditioner) has its own compressor and refrigerant instead. Both draw warm room air in, cool it and blow it back. Mainly used for the support rooms (telecom, ELV and electrical / UPS rooms) and smaller data halls.',
   src:['Electrical engineer: heat from the UPS and electrical equipment in each room','Room layouts'],
   rules:['Telecom (MMR), ELV and electrical / UPS rooms: size for the equipment heat in each room.','Smaller data halls: about 10–15 kW per rack (initial screening range; validate against the rack and equipment data).','Spare units in every room for redundancy, to the selected Tier.'],docs:['CRAH / CRAC selection and layout per room'],std:['ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m2-l2',dec:'Decide whether fan walls serve the data hall.',t:'Fan walls in a gallery (room level)',type:'opt',badge:'Common in hyperscale',sum:'A fan wall is a large array of fans and chilled-water coils built into a wall of a corridor (gallery) beside the data hall. It supplies cold air to the whole hall at low speed and takes the hot air back, keeping the cooling equipment out of the white space.',
   src:['Step 1: IT load and airflow per rack','Step 2: rack layout'],
   rules:['Very large airflow with low fan power.','Keeps the cooling equipment out of the white space.','Pairs with hot aisle containment.'],docs:['Fan wall selection and gallery layout'],std:['ASHRAE Design Considerations for Datacom Equipment Centers','ASHRAE Best Practices for Datacom Facility Energy Efficiency']},
  {id:'m2-l3',dec:'Decide whether high-density rows need in-row coolers.',warn:'kW ranges are screening examples; validate against the rack and equipment data.',t:'In-row coolers (row level)',type:'opt',sum:'An in-row cooler is a cooling unit the size of a rack, placed between the racks. It takes hot air from the hot aisle, cools it with a chilled-water or refrigerant coil and blows it into the cold aisle, close to the heat.',
   src:['Step 1: rack power and airflow'],
   rules:['High-density rows, about 15–30 kW per rack (initial screening range; validate against the rack and equipment data).','Short air path, usually with containment.','Needs chilled-water piping into the row.'],docs:['In-row cooler selection'],std:['ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m2-l4',dec:'Decide whether racks need rear-door heat exchangers.',warn:'kW ranges are screening examples; validate against the rack and equipment data.',t:'Rear-door heat exchangers (rack level)',type:'opt',sum:'A rear-door heat exchanger replaces the back door of the rack with a chilled-water coil. The server fans push the hot exhaust through the coil (passive), or fans in the door help (active), so the air leaves the rack already cooled.',
   src:['Step 1: rack power and airflow'],
   rules:['About 20–50 kW per rack, passive or with fans (initial screening range; validate against the rack and equipment data).','No change to the servers.','Needs chilled-water hoses to each rack.'],docs:['Rear-door selection and piping'],std:['ASHRAE Design Considerations for Datacom Equipment Centers','ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers']},
 ],
 right:[
  {id:'m2-r1',dec:'Choose hot aisle containment with room supply.',warn:'Verify floor loads with the structural engineer; coordinate fire protection with the fire engineer and the authority having jurisdiction.',t:'Hot aisle containment: room supply, hot aisle return',type:'opt',badge:'Common for new builds',sum:'Cold air fills the room from the cooling units, with no raised floor; the enclosed hot aisle returns hot air straight to the coolers.',
   src:['Step 1: rack power and airflow','Structural engineer: floor loading'],
   rules:['Supply: into the room. A room without a raised floor avoids raised-floor loading limits; verify rack, equipment and floor loads with the structural engineer.','Return: enclosed hot aisle, ducted or through the ceiling, back to the coolers.','Coordinate fire detection and suppression for the containment with the fire-protection engineer and the authority having jurisdiction.'],docs:['Containment and air path layout'],std:['ASHRAE Design Considerations for Datacom Equipment Centers','NFPA 75 (fire protection inside the aisle)']},
  {id:'m2-r2',dec:'Choose cold aisle containment with raised floor supply.',warn:'Verify the floor with the structural engineer.',t:'Cold aisle containment: raised floor supply, room return',type:'opt',sum:'The floor void carries cold air to tiles in an enclosed cold aisle; hot air returns through the open room.',
   src:['Step 1: rack power and airflow','Architect: floor void depth'],
   rules:['Supply: perforated tiles inside the enclosed cold aisle; keep the floor void deep and clear.','Return: through the open room to the coolers.','The room runs hot: check staff areas and other equipment in it.'],docs:['Tile, containment and airflow layout'],std:['ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m2-r3',dec:'Choose chimney racks with a ceiling return.',warn:'Coordinate fire protection for the plenum with the fire engineer.',t:'Chimney racks: room supply, ceiling return',type:'opt',sum:'A chimney on each rack sends hot air into a sealed ceiling plenum back to the coolers; cold air is supplied into the room or through a raised floor.',
   src:['Architect: ceiling height','Rack vendor: chimney options'],
   rules:['Supply: into the room or through a raised floor.','Return: rack chimneys into a sealed ceiling plenum.','Needs a high ceiling; size the plenum for the return airflow.'],docs:['Ceiling plenum detail'],std:['ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m2-r4',dec:'Seal every gap, whatever the air strategy.',t:'Blanking panels and sealing',type:'sub',sum:'Blanking panels and seals stop hot air leaking back to the server inlets; needed with every strategy.',
   src:['Site survey of racks and gaps'],
   rules:['Blank every empty rack position.','Seal cable openings.','Seal gaps around and between racks.'],docs:['Sealing checklist'],std:['EU Code of Conduct for Data Centres']},
 ]},

{id:'mt',dec:'Define the rack liquid loop: coolant, temperatures, flows and CDUs.',title:'Liquid cooling: technology cooling loop (TCS)',scope:'liq',leftLabel:'Heat capture at the rack',rightLabel:'Loop design',
 sum:'The liquid loop that takes heat from the racks to the CDUs; it is sized from the IT vendor’s flow and temperature needs.',
   src:['Step 1: rack density, air / liquid split and liquid supply temperature','IT vendor liquid-cooling specification: flow, pressure drop and coolant'],
   rules:['Set the supply temperature and flow per rack from the IT vendor.','Keep the TCS separate from the facility water, through the CDUs.','Keep the coolant clean and the supply above the room dew point.'],docs:['TCS schematic: racks, manifolds and CDUs'],std:['ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers','ASHRAE liquid cooling W classes'],
 left:[
  {id:'m3-r2',dec:'Confirm the direct-to-chip flow and temperature for each rack type.',warn:'Liquid share and flows depend on the platform; confirm with the IT vendor.',t:'Direct-to-chip liquid cooling',type:'sub',badge:'For AI / GPU racks',sum:'Direct-to-chip cooling fixes cold plates (metal blocks with fine internal channels) onto the processors and memory. Coolant flows through the plates and carries the heat to the CDU; the rest of the server is still cooled by air.',
   src:['Step 1: liquid heat per rack and supply temperature','IT vendor: cold plate flow and pressure drop'],
   rules:['The liquid share depends on the platform: for example about 90% for an NVIDIA GB300 NVL72 rack in the vendor’s published configuration (Lenovo product guide). Confirm for the actual equipment.','A separate rack loop (TCS) and facility water (FWS).','Air cooling for the remaining heat.'],docs:['Rack flow, supply temperature and air / liquid split'],std:['ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers','ASHRAE liquid cooling W classes'],link:'rack'},
  {id:'m3-r4',dec:'Decide whether any racks use immersion.',t:'Immersion cooling',type:'opt',sum:'Immersion cooling puts the servers inside tanks of dielectric fluid (it does not conduct electricity). The fluid takes the heat from every component and is cooled through a heat exchanger. Single-phase fluid stays liquid; two-phase fluid boils and condenses.',
   src:['IT vendor: immersion-ready servers','Fluid manufacturer data'],
   rules:['Very high densities, very low fan power.','Needs handling equipment and floor loading checks.','Check PFAS rules for two-phase fluids.'],docs:['Fluid and floor loading study'],std:['OCP Advanced Cooling Solutions (immersion)']},
 ],
 right:[
  {id:'m3-r3',dec:'Select the CDUs: number, size, location and redundancy.',t:'Coolant distribution units (CDUs)',type:'sub',sum:'A CDU is the link between the racks and the building water. Inside it, a heat exchanger passes the rack heat to the facility water, pumps circulate the coolant to the racks, and filters and controls keep the coolant clean and at the right temperature and flow. Most are in-row or end-of-row units serving several racks.',
   src:['Step 3: rack flow and pressure (direct-to-chip)','CDU manufacturer data'],
   rules:['Duty and standby pumps, fine filtration.','Supply above the room dew point.','Check the response to a load jump or pump trip.'],docs:['CDU sizing and selection'],std:['ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers','OCP Advanced Cooling Solutions']},
  {id:'m4-r2',dec:'Specify the coolant, filtration and wetted materials.',warn:'Use only the coolant and materials the IT vendor approves.',t:'Coolant quality and materials',type:'sub',sum:'The coolant must stay clean: cold plates and CDUs have very small passages.',
   src:['IT vendor: approved coolant, filtration and materials'],
   rules:['Use the vendor-approved coolant (often treated water or PG25).','Filter the loop from commissioning on.','Check every wetted material is compatible.'],docs:['Coolant specification'],std:['ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers','OCP Advanced Cooling Solutions']},
  {id:'mt-r3',dec:'Specify the rack manifolds and connectors.',t:'Rack manifolds and quick connectors',type:'sub',sum:'Rack manifolds are the supply and return pipes inside the rack that feed coolant to each server. Quick connectors are dripless couplings that let a server be connected or removed without draining the loop.',
   src:['IT vendor: rack manifold and connector type'],
   rules:['Use the connector type the IT vendor specifies.','Size the manifolds for equal flow to every server.','Leak detection under the manifolds and CDUs.'],docs:['Manifold and connector specification'],std:['ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers','OCP Advanced Cooling Solutions']},
 ]},

{id:'m3',dec:'Choose the heat rejection plant and the facility water temperatures.',warn:'Compare options for the site: no plant is best everywhere.',title:'Facility water system (FWS)',leftLabel:'Heat rejection plant',rightLabel:'Water distribution',
 sum:'The building water loop that collects the heat from the air units (step 2) and the CDUs (step 3) and rejects it outdoors. The heat rejection plant (chillers, towers or dry coolers) is part of this loop.',
   src:['Step 1: IT load, climate and water availability','Steps 2–3: water temperatures for the air units and CDUs'],
   rules:['Compare options using the local climate, annual energy, peak power, water use, maintenance needs and lifecycle cost.','Use free cooling wherever the climate allows.','Size for the extreme design condition.'],docs:['FWS schematic: heat rejection plant, pumps, pipes and water temperatures'],std:['ASHRAE 90.1','ASHRAE 90.4'],link:'plant',
 left:[
  {id:'m3-l1',dec:'Compare air-cooled chillers for the site.',warn:'Results are site-dependent; compare for the site.',t:'Air-cooled chillers with free cooling',type:'opt',badge:'Zero water',sum:'An air-cooled chiller is a packaged unit with compressors, an evaporator that chills the water and condenser coils with fans that reject the heat to the outdoor air. With free-cooling coils (or separate dry coolers), the water is cooled by the outdoor air alone when it is cold enough. No water is used.',
   src:['Step 1: site extreme dry-bulb','Chiller manufacturer data'],
   rules:['The choice where water is not available.','Compare options using the local climate, annual energy, peak power, water use, maintenance needs and lifecycle cost.','Size for the capacity at the hottest hour.'],docs:['Chiller selection at the extreme ambient'],std:['AHRI 550/590','ASHRAE 90.1'],link:['plant','peak']},
  {id:'m3-l2',dec:'Compare water-cooled chillers with towers for the site.',warn:'Results are site-dependent; confirm reliable water first.',t:'Water-cooled chillers with cooling towers',type:'opt',badge:'Needs water',sum:'A water-cooled chiller rejects its heat to condenser water instead of air. The cooling tower cools that water by evaporating part of it into the outdoor air, close to the wet-bulb temperature. Water-cooled chillers can achieve low condensing temperatures and may provide more free-cooling hours, depending on climate, design and operating conditions. Compare annual performance for the project site.',
   src:['Step 1: wet-bulb design data and water availability','Tower manufacturer data'],
   rules:['Needs a reliable water supply, ideally TSE. Compare options using the local climate, annual energy, peak power, water use, maintenance needs and lifecycle cost.','Add a plate heat exchanger for free cooling.','Plan water treatment and Legionella control.'],docs:['Water balance and tower selection'],std:['CTI STD-201','ASHRAE 188'],link:['plant','hr']},
  {id:'m3-l3',dec:'Compare adiabatic and hybrid coolers for the site.',warn:'Results are site-dependent; compare for the site.',t:'Adiabatic and hybrid coolers',type:'opt',badge:'Less water',sum:'An adiabatic cooler is a dry cooler (finned coil and fans) with wetted pads or sprays in front of the coil; on hot days the water pre-cools the air by evaporation. A hybrid plant uses dry coolers and cooling towers together: dry most of the year, water only when needed.',
   src:['Step 1: climate and water availability','Manufacturer data'],
   rules:['Hybrid uses dry coolers and towers together. Compare options using the local climate, annual energy, peak power, water use, maintenance needs and lifecycle cost.','Adiabatic pads need maintenance.','Plan Legionella control.'],docs:['Annual water and energy comparison'],std:['ASHRAE 188'],link:['plant','hr']},
  {id:'m3-l4',dec:'Compare indirect evaporative units for the site.',t:'Indirect evaporative air units',type:'opt',sum:'An indirect evaporative unit is an air handler with an air-to-air heat exchanger. Outdoor air, cooled by spraying water on it, passes on one side; the data hall air passes on the other, so the two never mix. A small coil or compressor trims on the hottest days.',
   src:['Step 1: climate data','Manufacturer data and outdoor air quality survey'],
   rules:['Works best in dry climates.','Hall air stays separate from outdoor air.','Needs large units and openings.'],docs:['Unit selection and filtration specification'],std:['ASHRAE Particulate and Gaseous Contamination in Datacom Environments','ASHRAE Handbook — HVAC Applications (evaporative cooling)']},
 ],
 right:[
  {id:'m3-r5',dec:'Set the facility water loops, pumping and temperatures.',t:'Pumps, pipes and temperature loops',type:'sub',sum:'The facility water system (FWS) is the building chilled-water loop: pipes and pumps that carry water from the chillers and free-cooling heat exchangers to the CDUs and the air cooling units, and back.',
   src:['Step 3: CDU water temperatures and flows','Step 2: air unit water temperatures and flows'],
   rules:['Warm water to the CDUs, cooler water to the air units: often two temperature loops.','Size for the full build-out with a large ΔT.','Primary / secondary or variable primary pumping.'],docs:['FWS schematic and water temperatures'],std:['ASHRAE Handbook — HVAC Systems and Equipment','ASHRAE liquid cooling W classes']},
  {id:'m3-r6',dec:'Decide how the plant free cools.',t:'Water-side free cooling',type:'sub',sum:'Water-side free cooling uses a plate heat exchanger to cool the facility water with condenser water or dry-cooler water when the outdoor air is cool enough. The chillers then slow down (partial free cooling) or switch off (full free cooling).',
   src:['Step 1: climate data','Step 4: facility water temperatures'],
   rules:['The warmer the facility water, the more free-cooling hours.','Partial free cooling: pre-cool the return, the chillers trim the rest.','Size the heat exchanger for a small approach.'],docs:['Free-cooling hours and heat exchanger selection'],std:['ASHRAE 90.1 (economizers)','ASHRAE 90.4']},
 ]},

{id:'m4',dec:'Prove the design works in every case before construction.',title:'Calculations and verification',
 sum:'Turn the design into numbers: heat, flows, pipes, pumps, airflow and storage.',
   src:['Results of steps 1–4','Equipment manufacturers’ data'],
   rules:['Count every source of heat: IT, electrical and mechanical equipment, and the building.','Calculate design, part-load, phased and failure cases.','Gate: update steps 1–4 if the results or vendor submittals change the loads, temperatures or equipment.'],docs:['Calculation package: design, part-load, phased build-out and failure cases, with the assumptions'],std:['ASHRAE Handbook — Fundamentals','ASME B31.9'],
 left:[
  {id:'m4-l1',dec:'Calculate the total cooling load.',t:'Heat load',type:'sub',sum:'The total cooling load: every source of heat in the building, not only the IT. The cooling equipment is sized from it.',
   src:['Step 1: IT load','Electrical engineer: UPS, transformer and switchgear losses','Architect: building envelope data'],
   rules:['IT load: the critical load from step 1.','Electrical equipment: UPS, transformer, switchgear and battery room losses; mechanical equipment: fan, pump and CDU heat.','Building envelope: walls, roof and solar gains, plus lighting and people. Add them all to size the cooling equipment.'],docs:['Heat load calculation by room'],std:['ASHRAE Handbook — Fundamentals']},
  {id:'m4-l2',dec:'Calculate the flow for each loop.',t:'Flow and temperature difference',type:'sub',sum:'The flow each loop needs, from its heat and its supply / return difference.',
   src:['Step 5: heat load','Steps 2–4: supply and return temperatures'],
   rules:['Flow (L/s) ≈ heat (kW) ÷ (4.18 × ΔT in K): an approximation for water; use the actual fluid properties for glycol mixtures and other coolants.','A larger ΔT means less flow and smaller pipes.','Use two-way valves to avoid “low ΔT”.'],docs:['Flow schedule'],std:['ASHRAE Handbook — HVAC Systems and Equipment']},
  {id:'m4-l3',dec:'Size the pipes and select the pumps.',t:'Pipe sizing and pump head',type:'sub',sum:'Pipe sizes and pump head, balancing pipe cost against pump energy.',
   src:['Pipe routes from the layout','Manufacturers: equipment pressure drops'],
   rules:['Size pipes for a moderate velocity and friction loss.','Pump head from the worst circuit.','Select pumps near their best efficiency, on VFDs.'],docs:['Pressure drop calculation and pump selections'],std:['ASME B31.9','Hydraulic Institute standards']},
 ],
 right:[
  {id:'m4-r4',dec:'Find and fix every single point of failure.',t:'Failure analysis (FMEA and common-mode review)',type:'sub',sum:'A spare unit alone does not make the plant resilient. A failure review checks what happens when anything fails, including shared parts that could take out more than one path.',
   src:['Step 1: redundancy schematic and Tier','Steps 2–4: the selected systems'],
   rules:['Review cooling paths, power supplies, controls, sensors, valves, CDUs and shared pipes or headers.','Find common-mode failures: one event that takes out both a unit and its spare.','Fix each finding in the design and record it.'],docs:['FMEA and common-mode review report'],std:['IEC 60812 (FMEA)','Uptime Institute Tier Standard: Topology']},
  {id:'m4-r1',dec:'Confirm the airflow keeps every rack inlet in range.',warn:'CFD supports, and does not replace, vendor data and field tests.',scope:'air',t:'Airflow modelling (CFD)',type:'sub',badge:'Key check',sum:'A computer model of the airflow shows rack inlet temperatures before anything is built.',
   src:['Step 2: room layout and air strategy','Step 1: rack power and airflow'],
   rules:['Define the cases: normal operation, part load and the loss of each cooling unit.','Pass criteria: every rack inlet within the agreed limit, read at the defined points (typically bottom, middle and top of the rack front).','CFD supports, and does not replace, vendor data, field measurements and functional tests.'],docs:['CFD report'],std:['ASHRAE Thermal Guidelines (5th ed.)','ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m4-r3',dec:'Size the ride-through storage for the power-loss sequence.',warn:'Do not use a default duration; size for the project’s sequence.',t:'Ride-through tank',type:'sub',sum:'A ride-through tank is an insulated, stratified chilled-water tank: cold water at the bottom, warm at the top. During a power cut, UPS-backed pumps draw the stored cold water to keep the data hall cooled until the generators run and the chillers restart.',
   src:['Step 1: IT load and Tier','Electrical design: generator start time; chiller manufacturer: restart time'],
   rules:['Volume = load × time ÷ (water heat capacity × ΔT × efficiency), plus a margin.','Size for the project’s power-transfer and cooling-restart sequence; do not use a default duration without verification.','Pumps and CDUs on UPS.'],docs:['Tank sizing'],std:['Uptime Institute Tier Standard'],link:'ride'},
 ]},

{id:'m5',dec:'Define how the system runs, fails over and recovers.',title:'Controls and monitoring',
 sum:'Controls make the plant reach its efficiency and reliability targets.',
   src:['Design from steps 1–5','Owner / client operations team'],
   rules:['Variable speed on fans and pumps.','Automatic free-cooling changeover.','Automatic changeover to standby on any failure.'],docs:['Sequence of operations'],std:['ASHRAE Guideline 36','ASHRAE 135 (BACnet)'],
 left:[
  {id:'m5-l1',dec:'Set how fan speed is controlled.',scope:'air',t:'Air pressure and fan control',type:'sub',sum:'Fan speed follows the real airflow need, measured as pressure across the containment.',
   src:['Step 2: containment layout','Fan manufacturer data'],
   rules:['Measure the pressure across the containment.','Hold a small positive pressure in the cold aisle.','Control fan speed and coil valves separately.'],docs:['Fan control sequence'],std:['ASHRAE Best Practices for Datacom Facility Energy Efficiency','ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m5-l2',dec:'Set where rack temperatures are measured.',scope:'air',t:'Rack temperature and humidity sensors',type:'sub',sum:'Rack inlet sensors confirm the room stays in range and let the supply temperature rise safely.',
   src:['Step 2: rack layout','Owner / client monitoring needs'],
   rules:['Sensors at several heights on the rack fronts.','Use the warmest inlet to reset the supply temperature.','Alarm on any inlet out of range.'],docs:['Sensor layout'],std:['ASHRAE Thermal Guidelines']},
  {id:'m5-l3',dec:'Set leak detection, isolation and metering.',scope:'liq',t:'Leak detection and metering',type:'sub',sum:'Find leaks early around liquid cooling, and meter energy and water to track performance.',
   src:['Step 3: CDU and pipe layout','Owner / client metering needs'],
   rules:['Leak detection around CDUs and pipes.','Valves that isolate a leaking branch.','Meters on the main systems.'],docs:['Leak detection and metering layout'],std:['ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers','ASHRAE Real-Time Energy Consumption Measurements in Data Centers']},
 ],
 right:[
  {id:'m5-r1',dec:'Write how every unit runs in each mode.',t:'Sequence of operations',type:'sub',sum:'The written rules for how every unit runs in normal, free-cooling and emergency modes.',
   src:['Steps 2–5: plant design and equipment data'],
   rules:['Define every mode and the change between them.','Time delays so the plant does not switch back and forth.','Restart in steps after a power transfer.'],docs:['Sequence of operations'],std:['ASHRAE Guideline 36']},
  {id:'m5-r2',dec:'Set how chillers and pumps are staged.',t:'Chiller and pump staging',type:'sub',sum:'How many chillers and pumps run at each load, for energy and for safe changeover.',
   src:['Step 1: redundancy (Tier)','Chiller manufacturer: part-load performance; pump curves'],
   rules:['Several chillers at part load are often more efficient.','Start standby units automatically on a fault.','Safe valve positions on failure.'],docs:['Staging rules'],std:['ASHRAE Handbook — HVAC Systems and Equipment (central cooling plants)','ASHRAE 90.1']},
  {id:'m5-r3',dec:'Define the BMS and what it monitors.',t:'BMS and monitoring',type:'sub',sum:'One system for plant controls and monitoring, with live energy and water figures.',
   src:['Owner / client IT and operations requirements'],
   rules:['Redundant network, controllers on UPS.','Live PUE, WUE and temperatures.','Alarms by priority.'],docs:['BMS architecture and points list'],std:['ASHRAE 135 (BACnet)','ISO/IEC 30134 (PUE, WUE)']},
 ]},

{id:'m6',dec:'Issue a coordinated construction package.',title:'Design deliverables',
 sum:'Bring the design into one coordinated, clash-free construction package.',
   src:['All previous steps','Owner / client drawing and BIM standards'],
   rules:['All disciplines coordinated.','3D clash detection before fabrication.','Gate: confirm the vendor submittals match the design before issue.'],docs:['Issued-for-construction package'],std:['ISO 19650','CSI MasterFormat'],
 left:[
  {id:'m6-l1',dec:'Record every design input and decision.',t:'Basis of design report',type:'sub',sum:'The record of every design input, assumption and decision; commissioning tests against it.',
   src:['Owner / client brief and steps 1–6'],
   rules:['Keep it up to date through the project.','Record every design choice and why.','Get the owner / client to sign it off.'],docs:['Basis of design report'],std:['ASHRAE Guideline 0']},
  {id:'m6-l2',dec:'Show every pipe, valve and control loop.',t:'Piping and instrumentation diagrams',type:'sub',sum:'Show every pipe, valve, pump, sensor and control loop.',
   src:['Steps 3–4: plant design','Step 6: controls design'],
   rules:['Pipe sizes and flow directions.','Valve failure positions.','Standard instrument tags.'],docs:['P&ID drawings'],std:['ISA-5.1']},
  {id:'m6-l3',dec:'Draw the detailed layouts and single-line diagrams.',t:'Detailed design: layouts and single-line diagrams',type:'sub',sum:'The detailed drawings of the whole cooling system: where every duct, pipe and piece of equipment goes, and how they connect.',
   src:['Steps 2–6: selected equipment, flows and sizes','Architect, structural and electrical models'],
   rules:['Layouts: ducting, piping and equipment on every floor and in the plant areas, with the cooling zones (data halls, support rooms, plant rooms).','Single-line diagrams for the piping and the ducting: every piece of equipment, pipe and duct size, flow direction and valve or damper.','Redundant units on separate electrical paths, to the selected Tier; controls, CDUs and critical pumps on UPS.'],docs:['Ducting, piping and zoning layouts','Piping and ducting single-line diagrams, with the equipment'],std:['ISO 19650 (BIM coordination)','Uptime Institute Tier Standard','ASME B31.9']},
 ],
 right:[
  {id:'m6-r1',dec:'Tabulate every piece of equipment.',t:'Equipment schedules',type:'sub',sum:'Tables listing every piece of equipment with its numbers: capacity, flow, efficiency, power, weight and noise.',
   src:['Steps 2–5: equipment selections and calculations'],
   rules:['One schedule per equipment type: chillers, towers or coolers, CDUs, CRAHs, fan walls, pumps.','Design and part-load performance, electrical data, weights and noise.','Use the same tags as the drawings and diagrams.'],docs:['Equipment schedules'],std:['CSI MasterFormat Division 23']},
  {id:'m6-r4',dec:'Write the requirements for every system.',t:'Technical specifications',type:'sub',sum:'The written requirements for every system, used to tender, buy, install and test it.',
   src:['Steps 2–6: the design','Owner / client standards and approved manufacturers'],
   rules:['Cover every system: chillers, heat rejection, CDUs, CRAHs, fan walls, pumps, piping, valves, insulation, controls and water treatment.','For each: performance, materials, approved manufacturers, installation, factory and site tests, and commissioning.','Include spares, training, O&M manuals and warranty.'],docs:['Technical specifications'],std:['CSI MasterFormat Division 23 (HVAC) and 25 (Integrated Automation)','NBS (UK-style projects)']},
  {id:'m6-r2',dec:'Coordinate the layouts with the airflow model.',t:'Layouts and CFD report',type:'sub',sum:'Coordinated plans and sections of the white space, with the final airflow model.',
   src:['Step 5: CFD results','Architect, structural and electrical models'],
   rules:['Maintenance access around equipment.','Clash-free services.','Attach the final CFD report.'],docs:['Coordinated layouts'],std:['ISO 19650']},
  {id:'m6-r3',dec:'Issue the SOO and the control matrix.',t:'Sequence of operations (SOO) and control matrix',type:'sub',sum:'The issued SOO describes how every unit runs in each mode; the control matrix lists every alarm or event and how each piece of equipment responds.',
   src:['Step 6: sequence of operations'],
   rules:['SOO: normal, free cooling, partial free cooling, power loss and generator modes, and the change between them.','Control matrix: fire, leak and equipment failure responses.','Together they become the script for commissioning during construction.'],docs:['Issued sequence of operations (SOO)','Cause-and-effect control matrix'],std:['ASHRAE Guideline 0','Uptime Institute Tier Standard']},
 ]}

];

const START={id:'start',dec:'Confirm the project requirements before any design.',title:'Starting point: the project brief',
 sum:'Every design starts from the owner / client brief. The brief sets the project requirements; the design team evaluates the cooling approach (air, liquid or both) using the IT vendor data.',
 src:['Owner / client brief (Owner’s Project Requirements)','IT vendor data for the planned racks'],
 rules:['Air-cooled racks only: follow step 2, then steps 4–7.','Liquid-cooled racks (AI / GPU, direct-to-chip or immersion): follow step 3 for the liquid, and step 2 for the heat still removed by air.','Steps 1 and 4–7 apply to every project. The steps are iterative: revisit earlier decisions when calculations or vendor submittals change the loads, temperatures or equipment.'],
 docs:['Signed project brief: IT load, rack types, Tier and site'],std:['ASHRAE Guideline 0 (Owner’s Project Requirements)']};
// lessons: one page per roadmap step (body in tools/lessons/), linked from the step and its sub-steps (path from the roadmap page)
// narrow screens: wide drawings keep a legible minimum width and scroll sideways like the tables; print: the PDF edition (first: id of the first h2, which needs no page break)
const LESSON_CSS=first=>`<style>
@media (max-width:640px){.lfig.wide>a{display:block;overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:10px}.lfig.wide img{min-width:600px}.lfig.wide img[width="1100"]{min-width:720px}}
@page{size:A4;margin:14mm 14mm 16mm}
@media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{background:#fff}.sitebar,.sitefoot,.crumbs,.lnav,.lcalc,.noprint{display:none!important}
.wrap,.art{max-width:none;padding:0;margin:0}.art p,.art li{font-size:11pt;line-height:1.45}.art table{font-size:9.5pt}
.art h1{font-size:22pt}.art h2{break-before:page;border-top:0;padding-top:0;margin-top:0;font-size:16pt}.art h2#${first}{break-before:auto;margin-top:18px}
.art h2,.art h3{break-after:avoid}.lfig,.tw,.art tr,.eq,.ldel{break-inside:avoid}
.lfig img{max-height:92mm;width:auto;max-width:100%;margin:0 auto;border:0}.lfig img[width="1100"]{max-height:110mm}.lfig figcaption{font-size:9pt}
.art a{color:inherit;text-decoration:none}.art ol a[href^="http"]::after{content:" " attr(href);font-size:8pt;color:#555;word-break:break-all}}
</style>`;
const LESSONS=[{n:1,slug:'step-1-basis-of-design',file:'step-1.html',title:'Step 1: Basis of Design and Loads',
  desc:'Data center cooling basis of design: IT load and phasing, rack density and air / liquid split, climate and free cooling, redundancy, ASHRAE limits and targets.',
  seoTitle:'Data center cooling basis of design (roadmap step 1)',
  links:{'m1':'','m1-l1':'#it-load','m1-l2':'#rack-density','m1-l3':'#climate','m1-r1':'#redundancy','m1-r2':'#temperatures','m1-r3':'#targets'},
  thumb:'fig2.png',card:'The design inputs every later step is sized against: IT load, rack density, climate, Tier, temperatures and targets.',ui:2},
 {n:2,slug:'step-2-air-distribution-containment',file:'step-2.html',title:'Step 2: Air Distribution and Containment',
  desc:'Data hall air distribution: rack airflow, air / liquid heat split, cooling units, hot and cold aisle containment, bypass and recirculation, fan wall sizing with N+1.',
  links:{'m2':'','m2-l1':'#cooling-units','m2-l2':'#fan-wall','m2-l3':'#cooling-units','m2-r1':'#air-paths','m2-r2':'#air-paths','m2-r3':'#air-paths','m2-r4':'#leaks'},
  thumb:'5A.svg',card:'Rack airflow, containment, bypass and recirculation, and the fan wall count for the 20 MW example, with an N+1 outage check.',
  css:LESSON_CSS('heat-path'),ui:2},
 {n:3,slug:'step-3-liquid-cooling-at-the-rack',file:'step-3.html',title:'Step 3: Liquid Cooling at the Rack',
  desc:'Direct-to-chip cooling for AI racks: supply temperature and dew point margin, rack flow and pressure drop, cooling zones, pump duty, CDU selection with one unit isolated.',
  links:{'mt':'','m3-r2':'#rack-flow','m3-r4':'#liquid-racks','m3-r3':'#cdu','m4-r2':'#fluid','mt-r3':'#coolant-path'},
  thumb:'4A.svg',card:'Rack flow from vendor data, cooling zones, pump duty and the CDU count for the 120 AI racks, with one unit isolated.',
  ui:2},
 {n:4,slug:'step-4-facility-water-plant',file:'step-4.html',title:'Step 4: Facility Water System and Heat Rejection',
  desc:'Data center facility water plant: two water loops, plant comparison, hybrid dry coolers and towers, free-cooling hours, N+1 chillers, water use and the ASHRAE 90.4 MLC.',
  links:{'m3':'','m3-l1':'#plant-options','m3-l2':'#plant-options','m3-l3':'#plant-options','m3-r5':'#loops','m3-r6':'#free-cooling'},
  thumb:'5A.svg',card:'Two water loops, a plant comparison for Dallas, free-cooling hours, chillers with N+1, cooling towers, water use and the ASHRAE 90.4 check.',
  ui:2},
 {n:5,slug:'step-5-calculations-verification',file:'step-5.html',title:'Step 5: Calculations and Verification',
  desc:'Data center cooling calculations: complete heat load, water flows, pipe sizing, Darcy–Weisbach losses, critical circuit, pump selection, part load and failure cases.',
  links:{'m4':'','m4-l1':'#heat-load','m4-l2':'#flows','m4-l3':'#pipe-sizing','m4-r4':'#failure'},
  thumb:'6A.svg',card:'The complete heat load, pipe sizes, pressure drops, pump selection, part-load operation and failure cases for the Dallas hall, with the verified equipment schedule.',
  ui:2},
 {n:6,slug:'step-6-controls-monitoring',file:'step-6.html',title:'Step 6: Controls and Monitoring',
  desc:'Data center cooling controls: BMS architecture, sensors, set points, DP reset, pump staging, chiller sequencing, free-cooling modes, CDU controls, alarms and tests.',
  links:{'m5':'','m5-l1':'#setpoints','m5-l2':'#instruments','m5-l3':'#cdu','m5-r1':'#sequence','m5-r2':'#staging','m5-r3':'#architecture'},
  thumb:'2A.svg',card:'How the Dallas plant runs: instruments on the real circuits, zone DP reset, pump and chiller staging, free-cooling modes, CDU load steps, alarms and functional tests.',
  ui:2},
 {n:7,slug:'step-7-design-deliverables',file:'step-7.html',title:'Step 7: Design Deliverables',
  desc:'Data center cooling design deliverables: basis of design report, P&IDs, single-line diagrams, equipment schedules, specifications, CFD report, cause-and-effect matrix and submittal review.',
  links:{'m6':'','m6-l1':'#bod','m6-l2':'#pid','m6-l3':'#layouts','m6-r1':'#schedules','m6-r4':'#specifications','m6-r2':'#coordination','m6-r3':'#soo'},
  thumb:'4A.svg',card:'The Dallas construction package: basis of design record, P&IDs and tags, piping and electrical single-line diagrams, schedules, specifications, cause-and-effect matrix and submittal checks.',
  ui:2}];
const lessonLink=id=>{ for(const s of LESSONS) if(id in s.links) return `<p class="rlesson"><a href="${s.slug}/${s.links[id]}">Read the lesson: ${s.title} →</a></p>`; return ''; };
const list=a=>`<ul>${a.map(x=>`<li>${x}</li>`).join('')}</ul>`;
const tags=a=>`<div class="rstd">${a.map(x=>`<span>${x}</span>`).join('')}</div>`;
// detail block: shown in the side panel; also in the page for search engines and without JavaScript
const detail=(n,parent)=>`<div class="rd" id="d-${n.id}">${parent?`<p class="rpar">${parent}</p>`:''}<h3>${n.title||n.t}</h3>
<div class="rkey3"><div><h4>Decision</h4><p>${n.dec||''}</p></div><div><h4>Key inputs</h4>${list(n.src||[])}</div><div><h4>Deliverable</h4>${list(n.docs)}</div></div>${n.warn?`<p class="rwarn">${n.warn}</p>`:''}${lessonLink(n.id)}${n.link?`<p class="rlink">Try it: ${[].concat(n.link).map(k=>`<a href="${L[k][1]}">${L[k][0]} →</a>`).join(' · ')}</p>`:''}
<details class="rdet"><summary>Details</summary><p>${n.sum}</p><h4>Design rules</h4>${list(n.rules)}<h4>Standards</h4>${n.std.length?tags(n.std):`<p class="rnote">${n.stdNote||''}</p>`}</details></div>`;
const SC={air:'Air cooling',liq:'Liquid cooling'};
const scopeTag=(s,inh)=>s?`<span class="rsc ${s}${inh?" inh":""}">${SC[s]}</span>`:"";
const branch=(b,parent,side,ps)=>`<button class="rn ${b.type==='opt'?'ropt':'rsub'}" type="button" data-id="${b.id}" data-side="${side}">${(b.badge||b.scope||ps)?`<span class="rtags">${scopeTag(b.scope||ps,!b.scope&&!!ps)}${b.badge?`<span class="rbadge">${b.badge}</span>`:''}</span>`:''}<span class="rt">${b.t}</span></button>${detail(b,parent)}`;
const order=['start'];ROADMAP.forEach(m=>{order.push(m.id);m.left.forEach(b=>order.push(b.id));m.right.forEach(b=>order.push(b.id));});

const head=(title,desc,url,root,extra)=>`<!DOCTYPE html>
<html lang="en" class="eng">
<head>
${GA}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Othman Energy Lab</title>
<meta name="description" content="${esc(desc)}">
<link rel="icon" href="${root}shared/img/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${root}shared/img/apple-touch-icon.png">
<meta name="theme-color" content="#0f1b2d">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Othman Energy Lab">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${B}shared/img/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<link rel="canonical" href="${url}">
<meta name="twitter:card" content="summary_large_image">
<meta name="author" content="Mutaz Othman">
<link rel="stylesheet" href="${root}shared/css/base.css">
<link rel="stylesheet" href="${root}shared/css/theme-eng.css?v=8">
${extra||''}
</head>`;

// ---------- roadmap page ----------
{
  const url=B+'learn/data-center-cooling-roadmap/', root='../../';
  const title='Data Center Cooling Design Roadmap';
  const desc='Step-by-step roadmap for designing a data center cooling system: basis of design, containment, plant and heat rejection, calculations, controls and deliverables.';
  const ld={'@context':'https://schema.org','@graph':[{'@type':'LearningResource',name:title,description:desc,url,learningResourceType:'Roadmap',inLanguage:'en',
    publisher:{'@id':B+'#org'}},
    {'@type':'BreadcrumbList',itemListElement:[['Home',''],['Learn','learn/'],[title,'learn/data-center-cooling-roadmap/']].map(([n,u],i)=>({'@type':'ListItem',position:i+1,name:n,item:B+u}))}]};
  const body=ROADMAP.map((m,i)=>`
  <section class="rm" id="${m.id}">
    <div class="rcol rleft">${m.leftLabel?`<p class="rcap">${m.leftLabel}</p>`:''}${m.left.map(b=>branch(b,m.title,'left',m.scope)).join('')}</div>
    <div class="rcol rmid"><button class="rn rspine" type="button" data-id="${m.id}"><span class="rnum">${i+1}</span><span class="rt">${m.title}</span></button>${detail(m)}</div>
    <div class="rcol rright">${m.rightLabel?`<p class="rcap">${m.rightLabel}</p>`:''}${m.right.map(b=>branch(b,m.title,'right',m.scope)).join('')}</div>
  </section>`).join('');
  const html=`${head(title,desc,url,root,`<link rel="stylesheet" href="../roadmap.css">\n<script type="application/ld+json">${JSON.stringify(ld)}</script>`)}
<body>
<header class="sitebar" data-root="${root}" data-page="learn"></header>
<main class="wrap">
  <div class="rhead">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="${root}">Home</a> / <a href="../">Learn</a> / Data Center Cooling Design Roadmap</nav>
    <h1>${title}</h1>
    <p class="lead">Start from the project brief, then seven design steps to the construction stage. Click any step for details.</p>
    <p class="rlessons">Lessons: ${LESSONS.map(s=>`<a href="${s.slug}/">${s.title} →</a>`).join(' · ')}</p>
    <div class="rtools">
      <div class="rkey"><span><i class="k1"></i>Main step</span><span><i class="k2"></i>Design step</span><span><i class="k3"></i>Design option</span><span class="rsc air">Air cooling</span><span class="rsc liq">Liquid cooling</span></div>
      <label class="rsearch"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="rq" type="search" placeholder="Search: CDU, CFD, hot aisle…" aria-label="Search the roadmap"></label>
    </div>
  </div>
  <div class="rstage" id="rstage"><svg class="rlines" id="rlines" aria-hidden="true"></svg>
  <div class="rm rmstart"><div class="rcol rleft"></div><div class="rcol rmid"><button class="rn rspine rstart" type="button" data-id="start"><span class="rnum">▶</span><span class="rt">Starting point: the project brief</span></button>${detail(START)}</div><div class="rcol rright"></div></div>${body}
  <div class="rm rmend"><div class="rcol rleft"></div><div class="rcol rmid"><div class="rend"><span>End of the design stage</span><b>Construction stage</b></div></div><div class="rcol rright"></div></div>
  </div>
  <p class="toolfoot" style="padding:0">An orientation roadmap, not a complete engineered design. Use the editions of the standards adopted for the project, and follow local codes, the project requirements and the equipment vendors’ limits.</p>
</main>
<div class="rback" id="rback" hidden></div>
<aside class="rpanel" id="rpanel" aria-label="Step details" aria-hidden="true">
  <div class="rph"><span id="rptag"></span><button type="button" id="rclose" aria-label="Close">✕</button></div>
  <div class="rpb" id="rpb"></div>
  <div class="rpf"><button type="button" class="btn" id="rprev">← Previous</button><button type="button" class="btn primary" id="rnext">Next →</button></div>
</aside>
<footer class="sitefoot" data-root="${root}"></footer>
<script src="${root}shared/js/site.js"></script>
<script>window.RM_ORDER=${JSON.stringify(order)};</script>
<script src="../roadmap.js"></script>
</body>
</html>
`;
  fs.mkdirSync(path.join(ROOT,'learn','data-center-cooling-roadmap'),{recursive:true});
  fs.writeFileSync(path.join(ROOT,'learn','data-center-cooling-roadmap','index.html'),html);
}

// ---------- lesson pages: learn/data-center-cooling-roadmap/<slug>/ (figures fig1.png… sit beside the page) ----------
const LCSS=`<style>
.art{max-width:880px;padding:36px 0 24px}
.art h1{font-size:clamp(26px,3.4vw,38px);line-height:1.15;letter-spacing:-.02em;margin:6px 0 8px}
.art .meta{font-size:13px;color:var(--muted);margin:0 0 22px}
.art h2{font-size:22px;margin:34px 0 10px;padding-top:18px;border-top:1px solid var(--border);color:var(--brand-ink);clear:both}
.art h3{font-size:16.5px;margin:20px 0 6px}
.art p,.art li{font-size:16px;line-height:1.65;color:var(--text2)}
.art ul,.art ol{padding-left:22px}
.art .eq{font-family:Georgia,'Times New Roman',serif;font-size:16.5px;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:10px 14px;color:var(--text);text-align:center;overflow:hidden}
.art .tw{overflow-x:auto;margin:10px 0;clear:both}
.art table{border-collapse:collapse;width:100%;font-size:14px}
.art th,.art td{border-bottom:1px solid var(--border);padding:7px 8px;text-align:left;vertical-align:top}
.art th,.art td{white-space:normal}.art th{background:var(--surface)}
.art tr.tot td{font-weight:700}
.art tr.grp td{color:var(--brand-ink);font-weight:700;background:color-mix(in srgb,var(--brand) 6%,transparent)}
.art a:not(.btn){color:var(--brand-ink)}
.lbox{border-left:4px solid var(--brand);background:var(--surface);border-radius:0 10px 10px 0;padding:6px 18px 4px;margin:18px 0}
.lbox h4{margin:10px 0 0;font-size:16px}
.lex{border-left:4px solid var(--brand);background:var(--surface);border-radius:0 10px 10px 0;padding:12px 18px;margin:16px 0;font-size:16px;line-height:1.65;color:var(--text2);clear:both}
.ldel{background:color-mix(in srgb,var(--brand) 7%,transparent);border-radius:8px;padding:8px 14px;clear:both}
.lsrc{font-size:13px!important;color:var(--muted)!important;margin-top:4px}
.lfig{margin:6px 0 16px}
.lfig img{display:block;width:100%;height:auto;background:#fff;border:1px solid var(--border);border-radius:10px}
.lfig figcaption{font-size:13px;color:var(--muted);margin-top:6px}
@media (min-width:820px){.lfig{float:right;width:46%;margin:4px 0 14px 26px}.lfig.wide{float:none;width:auto;margin:10px 0 18px}}
.lcalc{border-left:4px solid var(--brand);background:var(--surface);border-radius:0 10px 10px 0;padding:6px 18px 12px;margin:18px 0;clear:both}
.lcalc .lin{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:4px 14px}
.lcalc input:invalid{border-color:#c0392b}
.lcalc output{display:block;margin:12px 0;font-size:15px;line-height:1.6;color:var(--text)}
.lnav{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:34px 0 8px;padding-top:18px;border-top:1px solid var(--border);clear:both}
.lnav span{color:var(--muted);font-size:14.5px;align-self:center}
.lnav>div{display:flex;gap:12px;flex-wrap:wrap}
</style>`;
// layout 2 (ui:2): compact sticky contents menu, text/figure split blocks, figure viewer; shared/css/lesson.css + shared/js/lesson.js
const H2=/<h2 id="([^"]+)">(\d+\.\d+)\s+([^<]+)<\/h2>/g;
// keep a number and its unit together in running text (not inside tags or scripts)
const nbsp=t=>t.split(/(<script[\s\S]*?<\/script>|<[^>]+>)/).map((x,i)=>i%2?x:x.replace(/(\d) (?=°C|K\b|kW|MW|L\/min|L\/s|kPa|psi|µm|m³\/s|%)/g,'$1\u00a0')).join('');
// figure captions (title line .ct, source line .cs) plus an Enlarge link to the drawing (lesson.js opens it in the viewer)
const figs=t=>t.replace(/(<figure class="lfig[^"]*"><a href="([^"]+)">[\s\S]*?<\/a>)<figcaption>([\s\S]*?)<\/figcaption>/g,'$1<figcaption><span class="cw">$3</span><a class="zbtn" href="$2">Enlarge</a></figcaption>');
const lessonV2=(s,body,url,root,ld)=>{
  const toc=[...body.matchAll(H2)].map(m=>({id:m[1],n:m[2],t:m[3]}));
  const list=`<ol>${toc.map(x=>`<li><a href="#${x.id}"><span class="n">${x.n}</span><span>${x.t}</span></a></li>`).join('')}</ol>`;
  const lk=`<div class="lk"><a href="#references">References</a><a href="Step-${s.n}.pdf">PDF edition (A4)</a><a href="../">Roadmap overview</a></div>`;
  const short=s.title.replace(/^Step \d+:\s*/,'');
  const pv=LESSONS.find(x=>x.n===s.n-1), nx=LESSONS.find(x=>x.n===s.n+1);
  return `${head(s.seoTitle||s.title,s.desc,url,root,`<link rel="stylesheet" href="${root}shared/css/lesson.css?v=6">\n<script type="application/ld+json">${JSON.stringify(ld)}</script>`)}
<body class="lv2">
<header class="sitebar" data-root="${root}" data-page="learn"></header>
<div class="lwrap">
<main class="art lv" id="main">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="${root}">Home</a> / <a href="../../">Learn</a> / <a href="../">Data Center Cooling Design Roadmap</a> / Step ${s.n}</nav>
  <h1>${s.title}</h1>
  <p class="meta">Data Center Cooling Design Roadmap · Step ${s.n} of ${ROADMAP.length} · By <a href="${root}about/#founder">Eng. Mutaz Othman</a></p>
  <details class="lmtoc"><summary><span class="lb">Contents</span><span class="cur"></span></summary><nav class="pn" aria-label="Lesson contents"><p class="tt">Step ${s.n} of ${ROADMAP.length} · ${short}</p>${list}${lk}</nav></details>
${figs(nbsp(body)).replace(H2,'<h2 id="$1"><span class="sn">$2</span> $3</h2>')}
  <div class="lnav"><div><a class="btn" href="../">← Back to the roadmap</a>${pv?`<a class="btn" href="../${pv.slug}/">← ${pv.title}</a>`:''}</div>${nx?`<a class="btn primary" href="../${nx.slug}/">${nx.title} →</a>`:`<span>Next: ${s.next}</span>`}</div>
</main>
</div>
<footer class="sitefoot" data-root="${root}"></footer>
<script src="${root}shared/js/site.js"></script>
<script src="${root}shared/js/lesson.js?v=6"></script>
</body>
</html>
`;
};
for(const s of LESSONS){
  const url=`${B}learn/data-center-cooling-roadmap/${s.slug}/`, root='../../../';
  const ld={'@context':'https://schema.org','@graph':[{'@type':'TechArticle',headline:s.title,description:s.desc,url,mainEntityOfPage:url,inLanguage:'en',learningResourceType:'Lesson',
    isPartOf:{'@type':'LearningResource',name:'Data Center Cooling Design Roadmap',url:B+'learn/data-center-cooling-roadmap/'},author:{'@type':'Person','@id':B+'about/#mutaz-othman',name:'Mutaz Othman',url:B+'about/'},publisher:{'@id':B+'#org'}},
    {'@type':'BreadcrumbList',itemListElement:[['Home',''],['Learn','learn/'],['Data Center Cooling Design Roadmap','learn/data-center-cooling-roadmap/'],[s.title,`learn/data-center-cooling-roadmap/${s.slug}/`]].map(([n,u],i)=>({'@type':'ListItem',position:i+1,name:n,item:B+u}))}]};
  const body=fs.readFileSync(path.join(__dirname,'lessons',s.file),'utf8');
  const html=s.ui===2?lessonV2(s,body,url,root,ld):`${head(s.seoTitle||s.title,s.desc,url,root,`${LCSS}${s.css?'\n'+s.css:''}\n<script type="application/ld+json">${JSON.stringify(ld)}</script>`)}
<body>
<header class="sitebar" data-root="${root}" data-page="learn"></header>
<main class="wrap">
<article class="art">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="${root}">Home</a> / <a href="../../">Learn</a> / <a href="../">Data Center Cooling Design Roadmap</a> / Step ${s.n}</nav>
  <h1>${s.title}</h1>
  <p class="meta">Data Center Cooling Design Roadmap · Step ${s.n} of ${ROADMAP.length} · By <a href="${root}about/#founder">Eng. Mutaz Othman</a></p>
${body}
  <div class="lnav"><div><a class="btn" href="../">← Back to the roadmap</a>${(pv=>pv?`<a class="btn" href="../${pv.slug}/">← ${pv.title}</a>`:'')(LESSONS.find(x=>x.n===s.n-1))}</div>${(nx=>nx?`<a class="btn primary" href="../${nx.slug}/">${nx.title} →</a>`:`<span>Next: ${s.next}</span>`)(LESSONS.find(x=>x.n===s.n+1))}</div>
</article>
</main>
<footer class="sitefoot" data-root="${root}"></footer>
<script src="${root}shared/js/site.js"></script>
</body>
</html>
`;
  fs.mkdirSync(path.join(ROOT,'learn','data-center-cooling-roadmap',s.slug),{recursive:true});
  fs.writeFileSync(path.join(ROOT,'learn','data-center-cooling-roadmap',s.slug,'index.html'),html);
}

// ---------- Learn landing page ----------
{
  const url=B+'learn/', root='../';
  const title='Learn';
  const desc='Learning resources from Othman Energy Lab: step-by-step roadmaps for designing cooling systems for data centers and critical buildings.';
  const thumb=`<svg viewBox="0 0 400 210"><rect class="tbg" width="400" height="210"/><rect class="win" x="18" y="16" width="364" height="178" rx="10"/><circle class="dot" cx="34" cy="31" r="3.5"/><circle class="dot" cx="46" cy="31" r="3.5"/><circle class="dot" cx="58" cy="31" r="3.5"/><path class="sep" d="M18 44H382"/>
<path d="M200 60V180" style="stroke:var(--brand);stroke-width:2.5"/>
${[70,112,154].map((y,i)=>`<rect x="160" y="${y}" width="80" height="22" rx="6" style="fill:var(--brand)"/><text x="200" y="${y+15}" text-anchor="middle" style="fill:#fff;font-size:11px;font-weight:700">Step ${i+1}</text>
<path d="M160 ${y+11}C135 ${y+11} 130 ${y+4} 112 ${y+4}M160 ${y+11}C135 ${y+11} 130 ${y+18} 112 ${y+18}M240 ${y+11}C265 ${y+11} 270 ${y+4} 288 ${y+4}M240 ${y+11}C265 ${y+11} 270 ${y+18} 288 ${y+18}" style="fill:none;stroke:color-mix(in srgb,var(--brand) 55%,transparent);stroke-width:1.3;stroke-dasharray:3 3"/>
<rect x="40" y="${y-2}" width="72" height="11" rx="4" class="lab"/><rect x="40" y="${y+13}" width="72" height="11" rx="4" class="lab"/><rect x="288" y="${y-2}" width="72" height="11" rx="4" class="lab"/><rect x="288" y="${y+13}" width="72" height="11" rx="4" class="lab"/>`).join('')}</svg>`;
  const ldL={"@context":"https://schema.org","@graph":[{"@type":"CollectionPage","name":"Learn · Othman Energy Lab","url":url,"description":desc,"isPartOf":{"@id":B+"#website"},"publisher":{"@id":B+"#org"},"hasPart":[{"@type":"LearningResource","name":"Data Center Cooling Design Roadmap","url":B+"learn/data-center-cooling-roadmap/","learningResourceType":"Roadmap"}]},
    {"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home","item":B},{"@type":"ListItem","position":2,"name":"Learn","item":url}]}]};
  const html=`${head('Learn data center cooling design',desc,url,root,`<script type="application/ld+json">${JSON.stringify(ldL)}</script>
<style>
.lhead{padding:36px 0 10px}.lhead h1{font-size:clamp(28px,3.6vw,40px);letter-spacing:-.025em;margin:6px 0 8px}.lhead p{margin:0;color:var(--text2);font-size:16px;max-width:62ch}
.lthumb{background:#fff;aspect-ratio:400/210;overflow:hidden;display:flex;align-items:center;justify-content:center}.lthumb img{height:100%;width:auto;max-width:100%;object-fit:contain}
.lgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px;padding:18px 0 40px}
</style>`)}
<body>
<header class="sitebar" data-root="${root}" data-page="learn"></header>
<main class="wrap">
  <div class="lhead">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="${root}">Home</a> / Learn</nav>
    <h1>Learn</h1>
    <p>Step-by-step roadmaps for designing cooling systems, from the project brief to the construction stage.</p>
  </div>
  <div class="alist2 lrows">
    <article class="arow"><a class="arl" href="data-center-cooling-roadmap/"><span class="athumb lsvg thumb" aria-hidden="true">${thumb}</span><span class="ag">Roadmap · Data Centers · ${ROADMAP.length} steps</span><strong>Data Center Cooling Design Roadmap</strong><span class="ad">Seven design steps from the project brief to the construction stage, with the decisions, inputs and deliverables for each.</span></a><span class="atl lst">${LESSONS.length} of ${ROADMAP.length} lessons published</span></article>
${LESSONS.map(s=>`    <article class="arow"><a class="arl" href="data-center-cooling-roadmap/${s.slug}/"><img class="athumb" src="data-center-cooling-roadmap/${s.slug}/${s.thumb}" alt="" width="132" height="88" loading="lazy" decoding="async"><span class="ag">Lesson · Roadmap step ${s.n}</span><strong>${s.title}</strong><span class="ad">${s.card}</span></a></article>`).join('\n')}
  </div>
</main>
<footer class="sitefoot" data-root="${root}"></footer>
<script src="${root}shared/js/site.js"></script>
</body>
</html>
`;
  fs.mkdirSync(path.join(ROOT,'learn'),{recursive:true});
  fs.writeFileSync(path.join(ROOT,'learn','index.html'),html);
}
console.log('learn: index + roadmap,',order.length,'steps');
