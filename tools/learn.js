// Learn section: writes learn/index.html and learn/data-center-cooling-roadmap/index.html from the content below.
// Usage: node tools/learn.js   (then node tools/build.js to refresh the sitemap)
// The roadmap text is written into the page (readable without JavaScript); learn/roadmap.js adds the side panel, search and connector lines.
const fs=require('fs'), path=require('path');
const ROOT=path.join(__dirname,'..'), B='https://www.oenergylab.com/';
const GA=`<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=GTM-WMV8R23W"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-FSNWF5QMP9');
</script>`;
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');

// links to our own tools and articles, used only where a step really uses them (paths from the roadmap page)
const L={
  plant:['Cooling Plant Selector','../../data-centers/cooling-plant/index.html'],
  ride:['Ride-Through Tank','../../data-centers/ride-through-tank/index.html'],
  rack:['Liquid Rack Cooling','../../data-centers/rack-cooling/index.html'],
  hr:['Cooling towers vs adiabatic vs dry coolers','../../articles/cooling-towers-vs-adiabatic-vs-dry-coolers/index.html'],
  mlc:['ASHRAE 90.4 MLC explained','../../articles/ashrae-90-4-mlc/index.html'],
};

// type: 'sub' = design step, 'opt' = design option; badge: short neutral label
const ROADMAP=[
{id:'m1',title:'Basis of design and loads',
 sum:'Fix the design inputs before choosing any equipment: IT load and phasing, rack density, site climate, redundancy and targets. Every later decision depends on them.',
 src:['Owner / client brief (Owner’s Project Requirements)','IT vendor data','ASHRAE climatic design data for the site'],
   rules:['IT load at day one and at full build-out, in kW or MW, from the owner / client brief.','Rack density mix: standard, high density and AI / GPU.','Climate design conditions and the redundancy level.'],
 docs:['Basis of Design (BoD)','IT load and phasing schedule'],std:['ASHRAE 90.4','ASHRAE Thermal Guidelines','Uptime Institute Tier Standard'],
 left:[
  {id:'m1-l1',t:'IT load and phasing',type:'sub',sum:'The IT load is the design input everything else is sized from. It comes from the owner / client, not from the cooling design, and most data halls open far below it.',
   src:['Owner / client brief: critical IT load and phases','IT vendor rack data','Electrical design: UPS capacity'],
   rules:['Get the critical IT load (kW or MW) and its phases from the owner / client brief (Owner’s Project Requirements): for colocation, the leasable IT capacity; for enterprise or AI, the IT roadmap.','Check it against the IT vendor’s rack power (maximum, not nameplate) × the number of racks, and against the UPS capacity in the electrical design.','Size headers and underground pipes for the full build-out; add chillers, pumps and air handlers in modules as the halls fill; check chiller turndown at the day-one load.'],docs:['IT load schedule by phase, agreed with the owner / client','Plant expansion plan'],std:['ASHRAE 90.4 (MLC checked at 25–100% IT load)','ASHRAE IT Equipment Power Trends']},
  {id:'m1-l2',t:'Rack density',type:'sub',sum:'Rack power decides how the heat is captured. Air alone reaches its practical limit at about 20–30 kW per rack, even with containment.',
   src:['IT vendor data sheets: maximum rack power and the air / liquid split','Owner / client IT roadmap'],
   rules:['Up to about 10–15 kW per rack: air cooling with containment.','About 15–50 kW: in-row coolers or rear-door heat exchangers.','Above that (AI / GPU racks): direct-to-chip liquid cooling plus air for the remaining heat.'],docs:['Rack density map','Air / liquid heat split'],std:['ASHRAE IT Equipment Power Trends','ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers']},
  {id:'m1-l3',t:'Site climate and free cooling',type:'sub',sum:'The local climate sets how many hours a year the plant can cool without compressors, and whether evaporative cooling makes sense.',
   src:['ASHRAE Handbook climatic design data for the nearest station','An hourly weather year (TMY / TMYx) for the site','Water authority: water availability and limits'],
   rules:['Use the ASHRAE extreme and 0.4% dry-bulb and wet-bulb design values.','Count free-cooling hours from a full hourly weather year (8,760 h).','Check water availability before choosing evaporative equipment.'],docs:['Design conditions','Annual free-cooling hours'],std:['ASHRAE Handbook — Fundamentals'],link:'plant'},
 ],
 right:[
  {id:'m1-r1',t:'Redundancy and Tier level',type:'sub',sum:'The owner / client selects the Tier. It sets how many spare units the cooling plant has, how many distribution paths, and whether cooling must continue through a power cut.',
   src:['Owner / client brief: the required Tier or availability','Operator or insurer requirements'],
   rules:['Tier I, basic capacity: one distribution path and no spare units (N). Any failure or maintenance stops cooling.','Tier II, redundant components: spare chillers, pumps and coolers (typically N+1) on one distribution path. A failed unit can be replaced; work on a pipe or valve still stops cooling.','Tier III, concurrently maintainable: spare units plus a second distribution path, so any unit, pipe or valve can be taken out for maintenance without stopping cooling.','Tier IV, fault tolerant: any single failure, of a unit or a path, does not affect the IT; systems are separated so one event cannot take out both; continuous cooling through a power cut.','ANSI/TIA-942 Rated-1 to Rated-4 follow the same four levels.'],docs:['Redundancy schematic built for the selected Tier: duty and spare units, distribution paths and isolation valves'],std:['Uptime Institute Tier Standard: Topology','ANSI/TIA-942']},
  {id:'m1-r2',t:'Air and liquid temperature limits',type:'sub',sum:'Warmer supply temperatures make chillers more efficient and add free-cooling hours. Use the warmest temperatures the IT allows.',
   src:['IT vendor data: allowable inlet temperature and coolant supply class','ASHRAE Thermal Guidelines'],
   rules:['Air, recommended range: 18–27 °C at the server inlet (ASHRAE Thermal Guidelines, 5th edition).','Liquid: ASHRAE W classes W17 to W45 set the maximum facility water supply.','Keep any liquid supply above the room dew point to avoid condensation.'],docs:['Supply temperature schedule'],std:['ASHRAE Thermal Guidelines (5th ed.)','ASHRAE liquid cooling W classes']},
  {id:'m1-r3',t:'Energy and water targets',type:'sub',sum:'Set targets for energy, water and the cooling plant’s share at the start; they guide every equipment choice.',
   src:['Owner / client targets and contracts','Local energy code (where ASHRAE 90.4 is adopted)','Grid emission factor from the utility or national data'],
   rules:['PUE = total facility energy ÷ IT energy.','WUE = site water use (litres) ÷ IT energy (kWh).','Check the cooling plant against the ASHRAE 90.4 mechanical load component (MLC).'],docs:['Annual energy and water estimate'],std:['ISO/IEC 30134-2 (PUE)','ISO/IEC 30134-9 (WUE)','ASHRAE 90.4'],link:'mlc'},
 ]},

{id:'m2',title:'White space and containment',
 sum:'Keep cold supply air and hot exhaust air apart. Good containment raises the return temperature, increases cooling capacity and removes hot spots.',
 src:['Rack layout from the owner / IT team','IT vendor airflow data','Architect: room and ceiling dimensions'],
   rules:['Separate cold supply and hot exhaust completely.','Stop bypass air and recirculation through gaps.','Keep the air path short with low pressure drop.'],
 docs:['Containment layout','Airflow management specification'],std:['ASHRAE Design Considerations for Datacom Equipment Centers','EU Code of Conduct for Data Centres'],
 left:[
  {id:'m2-l1',t:'Hot aisle containment',type:'opt',badge:'Common for new builds',sum:'Encloses the hot aisle and returns the hot air straight to the coolers. The rest of the room stays at the cool supply temperature.',
   src:['Rack layout and IT airflow per rack (IT vendor)','Fire protection engineer and the local fire code'],
   rules:['Allows high return air temperatures and more free cooling.','The room stays comfortable for staff.','Coordinate fire detection and suppression inside the enclosed aisle.'],docs:['Containment drawings','Fire protection interface'],std:['NFPA 75','NFPA 76']},
  {id:'m2-l2',t:'Cold aisle containment',type:'opt',sum:'Encloses the cold aisle; the hot exhaust fills the room. Often the simplest retrofit for raised-floor rooms.',
   src:['Survey of the existing room (raised floor, ceiling height)','Rack layout'],
   rules:['Easy to add to an existing raised floor.','The open room runs hot: check staff areas and other equipment in the room.','Keep the cold aisle slightly above room pressure.'],docs:['Retrofit layout'],std:['ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m2-l3',t:'Chimney racks',type:'opt',sum:'A chimney on each rack sends hot air into a sealed ceiling return.',
   src:['Architect: ceiling height','Rack vendor: chimney options'],
   rules:['Very little mixing of hot and cold air.','Needs a high ceiling for the return plenum.'],docs:['Ceiling plenum detail'],std:['ASHRAE Design Considerations for Datacom Equipment Centers']},
 ],
 right:[
  {id:'m2-r1',t:'Slab floor with overhead return',type:'opt',badge:'Suits heavy AI racks',sum:'No raised floor: coolers supply air into the room and hot air returns overhead through the containment.',
   src:['Structural engineer: floor loading','IT vendor: rack weights','Architect: ceiling height'],
   rules:['No floor loading limit for heavy racks.','No obstructions under the floor.','Coordinate overhead power, cable trays and pipes carefully.'],docs:['Overhead services coordination'],std:['ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m2-r2',t:'Raised floor supply',type:'opt',sum:'The floor void is the cold-air supply, through perforated tiles in front of the racks.',
   src:['Architect: floor void depth','IT vendor: airflow per rack','Tile manufacturer: airflow data'],
   rules:['Deeper floors are needed for higher densities; keep the void clear.','Choose tile open area for the airflow each rack needs.','Keep pipes and cables from blocking the air.'],docs:['Tile and airflow schedule'],std:['ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m2-r3',t:'Blanking panels and sealing',type:'sub',sum:'Cheap, simple measures that stop hot air leaking back to the server inlets.',
   src:['Rack inventory and a site survey of gaps'],
   rules:['Blank every empty rack position.','Seal cable openings and gaps around racks.'],docs:['Sealing checklist'],std:['EU Code of Conduct for Data Centres']},
 ]},

{id:'m3',title:'Cooling plant and heat rejection',
 sum:'Choose how the heat leaves the building. The choice is mainly between energy, peak power and water, and depends on the climate and the water available.',
 src:['Loads and limits from step 1','Water authority: water availability','Utility tariffs','Equipment manufacturers’ data'],
   rules:['Compare options over a full weather year, not one design day.','Use free cooling (water-side economizer) wherever the climate allows.','Size chillers and heat rejection for the extreme design condition.'],
 docs:['Cooling plant schematic','Plant comparison: energy, peak power, water, cost'],std:['ASHRAE 90.1','ASHRAE 90.4'],link:'plant',
 left:[
  {id:'m3-l1',t:'Air-cooled chillers with free cooling',type:'opt',badge:'Zero water',sum:'Chillers reject heat to the outdoor air; free-cooling coils or dry coolers cool the water directly when the air is cool enough. No water use.',
   src:['Chiller manufacturer: capacity and efficiency at the site’s extreme ambient','ASHRAE climatic design data'],
   rules:['The choice where water is not available.','Highest energy use and peak power in hot climates.','Capacity falls as the outdoor air gets hotter: size for the extreme.'],docs:['High-ambient capacity check'],std:['AHRI 550/590','ASHRAE 90.1']},
  {id:'m3-l2',t:'Water-cooled chillers with cooling towers',type:'opt',badge:'Lowest energy and peak',sum:'Towers cool the condenser water close to the wet-bulb temperature, giving the most efficient chillers and the most free-cooling hours. Uses the most water.',
   src:['Water authority or TSE supplier: supply and quality','Tower manufacturer: CTI-certified performance','ASHRAE wet-bulb design data'],
   rules:['Best where a reliable water supply exists, ideally treated sewage effluent (TSE).','Add a plate heat exchanger for free cooling.','Needs water treatment and Legionella control.'],docs:['Water balance','Water treatment plan'],std:['CTI STD-201','ASHRAE 188'],link:'hr'},
  {id:'m3-l3',t:'Adiabatic and hybrid coolers',type:'opt',badge:'Less water',sum:'Run dry most of the year and use water only on hot days: much less water than towers, with some extra energy.',
   src:['Manufacturer: switch-over temperature and water use','Climate data and water availability'],
   rules:['Hybrid (dry coolers + towers) comes close to tower energy with far less water.','Adiabatic pads need maintenance and Legionella control.'],docs:['Annual water and energy comparison'],std:['ASHRAE 188']},
  {id:'m3-l4',t:'Indirect evaporative air units',type:'opt',sum:'Air handlers cool the data hall air through a heat exchanger wetted on the outside, without chillers for much of the year.',
   src:['Manufacturer performance data','Outdoor air quality survey','Climate data'],
   rules:['Works best in dry climates.','The hall air stays separate from outdoor air.','Large units and wall or roof openings.'],docs:['Air quality and filtration specification'],std:['ASHRAE Particulate and Gaseous Contamination in Datacom Environments','ASHRAE Handbook — HVAC Applications (evaporative cooling)']},
 ],
 right:[
  {id:'m3-r1',t:'In-row coolers and rear-door heat exchangers',type:'opt',sum:'Puts the cooling coil next to or on the back of the rack, removing heat before it reaches the room.',
   src:['IT vendor: rack load and airflow','Coil manufacturer data','Chilled-water temperatures from the plant design'],
   rules:['For higher-density air-cooled racks.','No change to the servers.','Needs chilled-water hoses to each rack.'],docs:['Rack-level piping detail'],std:['ASHRAE Design Considerations for Datacom Equipment Centers','ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers']},
  {id:'m3-r2',t:'Direct-to-chip liquid cooling',type:'sub',badge:'For AI / GPU racks',sum:'Coolant flows through cold plates on the processors and removes most of the rack heat. The rest is removed by air.',
   src:['IT vendor liquid-cooling specification: flow per rack, supply temperature, pressure drop and coolant'],
   rules:['Liquid takes most of the heat: about 90% for an NVIDIA GB300 NVL72 rack.','A separate technology cooling loop (TCS) serves the racks; the facility water (FWS) serves the CDUs.','Plan air cooling for the remaining heat.'],docs:['Air / liquid heat split','Rack flow and supply temperature'],std:['ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers','ASHRAE liquid cooling W classes'],link:'rack'},
  {id:'m3-r3',t:'Coolant distribution units (CDUs)',type:'sub',sum:'The CDU pumps the rack coolant, controls its temperature and flow, and passes the heat to the facility water.',
   src:['IT vendor: rack flow and pressure needs','CDU manufacturer data','Facility water temperatures from the plant design'],
   rules:['Duty and standby pumps, with fine filtration.','Keep the supply above the room dew point.','Check how fast the pump and valve respond to a load jump or pump trip.'],docs:['CDU sizing','Control and failure response'],std:['ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers','OCP Advanced Cooling Solutions']},
  {id:'m3-r4',t:'Immersion cooling',type:'opt',sum:'Servers sit in tanks of dielectric fluid that take almost all the heat.',
   src:['IT vendor: immersion-ready servers','Fluid manufacturer data','Structural engineer: floor loading'],
   rules:['Very high densities and very low fan power.','Needs immersion-ready servers and handling equipment.','Check the fluid choice against PFAS rules for two-phase systems.'],docs:['Fluid and floor loading study'],std:['OCP Advanced Cooling Solutions (immersion)']},
 ]},

{id:'m4',title:'Calculations and verification',
 sum:'Turn the concept into numbers: heat balance, flows, pipe sizes, pump heads, airflow and ride-through storage.',
 src:['Results of steps 1–3','Equipment manufacturers’ data','Pipe and duct routes from the layout'],
   rules:['Count every source of heat, not only the IT load.','Size flows and pipes for a large temperature difference.','Verify airflow and failure cases before construction.'],
 docs:['Heat balance','Hydraulic calculations','Airflow (CFD) report'],std:['ASHRAE Handbook — Fundamentals','ASME B31.9'],
 left:[
  {id:'m4-l1',t:'Heat balance',type:'sub',sum:'The plant must reject all the heat inside the building, not just the IT load.',
   src:['IT load (step 1)','Electrical engineer: UPS and transformer losses','Manufacturers: fan and pump power','Architect: envelope data'],
   rules:['Heat = IT + UPS and electrical losses + fans and pumps + lighting + the building envelope.','Missing these leaves the plant short on the hottest days.'],docs:['Heat balance sheet'],std:['ASHRAE Handbook — Fundamentals']},
  {id:'m4-l2',t:'Flow and temperature difference',type:'sub',sum:'A larger supply / return difference means less water flow, smaller pipes and less pump power.',
   src:['Loads from the heat balance','Supply and return temperatures from step 1 and the equipment'],
   rules:['Flow (L/s) = heat (kW) ÷ (4.18 × ΔT in K), for water.','Design for a large ΔT and avoid “low ΔT” with two-way control valves.'],docs:['Flow schedule'],std:['ASHRAE Handbook — HVAC Systems and Equipment']},
  {id:'m4-l3',t:'Pipe sizing and pump head',type:'sub',sum:'Balance pipe cost against pump energy over the plant’s life.',
   src:['Pipe routes from the layout','Manufacturers: equipment pressure drops','Valve and fitting data'],
   rules:['Size pipes for a moderate velocity and friction loss.','Pump head from the worst circuit: equipment, pipes, fittings and valves.','Select pumps near their best efficiency point, on VFDs.'],docs:['Pressure drop calculation','Pump selections'],std:['ASME B31.9','Hydraulic Institute standards']},
 ],
 right:[
  {id:'m4-r1',t:'Airflow modelling (CFD)',type:'sub',badge:'Key check',sum:'A computer model of the airflow shows hot spots and rack inlet temperatures before anything is built.',
   src:['Room and rack layout','IT vendor: rack load and airflow','Cooler manufacturer data'],
   rules:['Model normal operation and the loss of one cooling unit.','Every rack inlet within the ASHRAE recommended range.'],docs:['CFD report (normal and failure cases)'],std:['ASHRAE Thermal Guidelines (5th ed.)','ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m4-r2',t:'Coolant quality and materials',type:'sub',sum:'Cold plates and CDU heat exchangers have very small passages that clog or corrode without strict coolant quality.',
   src:['IT vendor: approved coolant, filtration and materials','CDU manufacturer'],
   rules:['Use the coolant the IT vendor approves (often treated water or propylene glycol, PG25).','Filter the loop and keep it clean from commissioning onwards.','Check every wetted material is compatible; avoid mixing aluminium with copper.'],docs:['Coolant specification','Materials list'],std:['ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers','OCP Advanced Cooling Solutions']},
  {id:'m4-r3',t:'Ride-through tank',type:'sub',sum:'A chilled-water tank keeps the data hall cooled while the generators start and the chillers restart after a power cut.',
   src:['Electrical design: generator start and transfer time','Chiller manufacturer: restart time','Loop supply and return temperatures'],
   rules:['Volume = load × time ÷ (water heat capacity × ΔT × tank efficiency), plus a margin.','Typically 5–15 minutes at full load.','Keep the pumps and CDUs on UPS, or the tank cannot deliver its cooling.'],docs:['Tank sizing'],std:['Uptime Institute Tier Standard'],link:'ride'},
 ]},

{id:'m5',title:'Controls and monitoring',
 sum:'The plant reaches its efficiency and reliability targets only through good control: variable speed, the right sensors and automatic changeover.',
 src:['Design from steps 1–4','Equipment control data from manufacturers','Owner / client operations team'],
   rules:['Control fan speed and coil valves separately.','Switch automatically between free cooling, partial free cooling and chillers.','Change over to standby equipment automatically on any failure.'],
 docs:['Sequence of operations','Points list and alarms'],std:['ASHRAE Guideline 36','ASHRAE 135 (BACnet)'],
 left:[
  {id:'m5-l1',t:'Air pressure and fan control',type:'sub',sum:'Fan power rises with the cube of speed, so controlling fans to the actual airflow saves a lot of energy.',
   src:['Containment layout','Fan manufacturer data'],
   rules:['Measure the pressure difference across the containment.','Control fan speed to hold a small positive pressure in the cold aisle.'],docs:['Sensor locations'],std:['ASHRAE Best Practices for Datacom Facility Energy Efficiency','ASHRAE Design Considerations for Datacom Equipment Centers']},
  {id:'m5-l2',t:'Rack temperature and humidity sensors',type:'sub',sum:'Rack inlet sensors confirm the room stays in range and allow the supply temperature to be raised safely.',
   src:['Rack layout','Owner / client monitoring needs'],
   rules:['Sensors at several heights on the rack fronts.','Use the warmest rack inlet to reset the supply temperature.'],docs:['Sensor layout'],std:['ASHRAE Thermal Guidelines']},
  {id:'m5-l3',t:'Leak detection and metering',type:'sub',sum:'Detect leaks early around liquid cooling, and meter energy to track performance.',
   src:['Pipe and CDU layout','Owner / client metering and reporting needs'],
   rules:['Leak detection around CDUs, pipes and under the floor.','Automatic valves to isolate a leaking branch.','Heat and electricity meters on the main systems.'],docs:['Leak detection zones','Metering schedule'],std:['ASHRAE Liquid Cooling Guidelines for Datacom Equipment Centers','ASHRAE Real-Time Energy Consumption Measurements in Data Centers']},
 ],
 right:[
  {id:'m5-r1',t:'Sequence of operations',type:'sub',sum:'The written rules for how every chiller, pump, valve and fan runs in normal, free-cooling and emergency modes.',
   src:['Plant design and equipment data','Owner / client operations team'],
   rules:['Use time delays between modes to stop the plant switching back and forth.','Restart the plant in steps after a power transfer.'],docs:['Sequence of operations'],std:['ASHRAE Guideline 36']},
  {id:'m5-r2',t:'Chiller and pump staging',type:'sub',sum:'How many chillers and pumps run at each load has a large effect on energy.',
   src:['Chiller manufacturer: part-load performance','Pump curves','Redundancy level (step 1)'],
   rules:['Several chillers at part load are often more efficient than fewer at full load.','Start standby pumps automatically on a fault or low pressure.','Set safe positions for every critical valve on failure.'],docs:['Staging rules','Failure modes review (FMEA)'],std:['ASHRAE Handbook — HVAC Systems and Equipment (central cooling plants)','ASHRAE 90.1']},
  {id:'m5-r3',t:'BMS and monitoring',type:'sub',sum:'Brings plant controls and data hall monitoring together, with live energy and water figures.',
   src:['Owner / client IT and operations requirements (DCIM)','Equipment communication protocols'],
   rules:['Redundant control network with UPS-backed controllers.','Show live PUE, WUE and temperatures.','Prioritise alarms so operators see what matters.'],docs:['Network architecture','Points list'],std:['ASHRAE 135 (BACnet)','ISO/IEC 30134 (PUE, WUE)']},
 ]},

{id:'m6',title:'Design deliverables',
 sum:'Bring the design together into a coordinated, clash-free construction package.',
 src:['All previous steps','Owner / client drawing and BIM standards'],
   rules:['Mechanical, electrical, plumbing and fire drawings fully coordinated.','3D model clash detection before fabrication.','Clear specifications for tendering the equipment.'],
 docs:['Issued-for-construction drawings and specifications','Coordinated 3D model'],std:['ISO 19650','CSI MasterFormat'],
 left:[
  {id:'m6-l1',t:'Basis of design report',type:'sub',sum:'The record of every design assumption, condition, redundancy rule and target. Commissioning tests against it.',
   src:['Owner / client brief and every design decision from steps 1–5'],
   rules:['Kept up to date through the project.','Records the owner’s requirements and the design choices.'],docs:['Basis of design report'],std:['ASHRAE Guideline 0']},
  {id:'m6-l2',t:'Piping and instrumentation diagrams',type:'sub',sum:'Show every pipe, valve, pump, CDU, sensor and control loop.',
   src:['Plant design, controls design (step 5) and equipment data'],
   rules:['Pipe sizes, flow directions and valve failure positions.','Instrument tags to a standard convention.'],docs:['P&ID drawings'],std:['ISA-5.1']},
  {id:'m6-l3',t:'Mechanical and electrical single-line diagrams',type:'sub',sum:'Show how the mechanical redundancy matches the electrical supply paths.',
   src:['Electrical engineer: single-line diagram','Mechanical redundancy (step 1)'],
   rules:['Redundant pumps and chillers fed from separate electrical paths.','Controls, CDUs and critical pumps on UPS.'],docs:['Single-line diagrams'],std:['Uptime Institute Tier Standard']},
 ],
 right:[
  {id:'m6-r1',t:'Equipment schedules and specifications',type:'sub',sum:'Performance tables and specifications used to buy the equipment.',
   src:['Equipment selections from manufacturers','Design performance from steps 3–4'],
   rules:['Full and part-load efficiency, electrical data, weights and noise.','Factory testing requirements for chillers, CRAHs and CDUs.'],docs:['Equipment schedules','Mechanical specifications'],std:['CSI MasterFormat Division 23']},
  {id:'m6-r2',t:'Layouts and CFD report',type:'sub',sum:'Coordinated plans and sections of the white space, with the final airflow model.',
   src:['Architect, structural and electrical models','CFD results (step 4)'],
   rules:['Maintenance access around coolers, CDUs and valves.','Attach the final CFD report.'],docs:['Coordinated layouts','CFD report'],std:['ISO 19650']},
  {id:'m6-r3',t:'Control matrix',type:'sub',sum:'A table of every alarm or event and how each piece of equipment responds.',
   src:['Sequence of operations (step 5)','Fire and electrical interfaces'],
   rules:['Normal, free cooling, power loss, generator, fire and leak modes.','Becomes the script for the integrated tests.'],docs:['Cause-and-effect matrix'],std:['ASHRAE Guideline 0','Uptime Institute Tier Standard']},
 ]},

{id:'m7',title:'Commissioning and testing',
 sum:'Prove the built system performs as designed, at full load and through simulated failures, before the IT goes live.',
 src:['Design documents (step 6)','Commissioning plan from the commissioning authority'],
   rules:['Commissioning led by an independent commissioning authority.','Flush and clean the water systems before connecting CDUs.','Test cooling through a full power-loss event.'],
 docs:['Test and balance report','Integrated systems test sign-off'],std:['ASHRAE Guideline 0','ASHRAE Guideline 1.1'],
 left:[
  {id:'m7-l1',t:'Factory tests, pressure tests and flushing',type:'sub',sum:'Check the equipment, the piping and the water cleanliness before start-up.',
   src:['Manufacturers’ test procedures','Piping code and specification','IT / CDU vendor: coolant cleanliness limits'],
   rules:['Witness factory tests of chillers and CDUs.','Pressure-test the piping to the code and specification.','Flush and filter until the water meets the coolant cleanliness limits.'],docs:['Pressure test certificates','Water quality reports'],std:['ASME B31.9','BSRIA BG 29']},
  {id:'m7-l2',t:'Functional tests and balancing',type:'sub',sum:'Test every system against the sequence of operations, and balance water and air flows.',
   src:['Design flows (step 4)','Sequence of operations (step 5)','Balancing contractor'],
   rules:['Balance water and air flows to the design.','Calibrate sensors and test every alarm.','Force failures to prove automatic changeover.'],docs:['Balancing report','Functional test records'],std:['ASHRAE Guideline 1.1']},
 ],
 right:[
  {id:'m7-r1',t:'Integrated systems test with load banks',type:'sub',badge:'Final sign-off',sum:'Heat-load banks create the full design load so the whole system can be tested together.',
   src:['Design load (step 1)','Load bank supplier','Test scripts from the commissioning authority'],
   rules:['Run at full load for long enough to reach steady conditions.','Fail one chiller or cooler at full load and confirm temperatures hold.'],docs:['Integrated test report'],std:['Uptime Institute Tier Certification']},
  {id:'m7-r2',t:'Power-loss test',type:'sub',sum:'Cut the utility power at full load to prove cooling continues through generator start and chiller restart.',
   src:['Ride-through design (step 4)','Electrical sequences','Owner / client approval to test'],
   rules:['Confirm the ride-through tank and UPS-backed pumps keep the data hall in range.','Record temperatures through the whole event.'],docs:['Power-loss test trend'],std:['ASHRAE Guideline 1.1']},
 ]},
];

const list=a=>`<ul>${a.map(x=>`<li>${x}</li>`).join('')}</ul>`;
const tags=a=>`<div class="rstd">${a.map(x=>`<span>${x}</span>`).join('')}</div>`;
// detail block: shown in the side panel; also in the page for search engines and without JavaScript
const detail=(n,parent)=>`<div class="rd" id="d-${n.id}">${parent?`<p class="rpar">${parent}</p>`:''}<h3>${n.title||n.t}</h3><p>${n.sum}</p>
${n.src?`<h4>Where the inputs come from</h4>${list(n.src)}`:''}<h4>Design rules</h4>${list(n.rules)}<h4>Deliverables</h4>${list(n.docs)}<h4>Standards</h4>${n.std.length?tags(n.std):`<p class="rnote">${n.stdNote||''}</p>`}${n.link?`<p class="rlink">Try it: <a href="${L[n.link][1]}">${L[n.link][0]} →</a></p>`:''}</div>`;
const branch=(b,parent,side)=>`<button class="rn ${b.type==='opt'?'ropt':'rsub'}" type="button" data-id="${b.id}" data-side="${side}">${b.badge?`<span class="rbadge">${b.badge}</span>`:''}<span class="rt">${b.t}</span></button>${detail(b,parent)}`;
const order=[];ROADMAP.forEach(m=>{order.push(m.id);m.left.forEach(b=>order.push(b.id));m.right.forEach(b=>order.push(b.id));});

const head=(title,desc,url,root,extra)=>`<!DOCTYPE html>
<html lang="en">
<head>
${GA}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Othman Energy Lab</title>
<meta name="description" content="${esc(desc)}">
<link rel="icon" href="${root}shared/img/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${root}shared/img/apple-touch-icon.png">
<meta name="theme-color" content="#a8326e">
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
${extra||''}
</head>`;

// ---------- roadmap page ----------
{
  const url=B+'learn/data-center-cooling-roadmap/', root='../../';
  const title='Data Center Cooling Design Roadmap';
  const desc='Step-by-step roadmap for designing a data center cooling system: basis of design, containment, cooling plant and heat rejection, calculations, controls, deliverables and commissioning.';
  const ld={'@context':'https://schema.org','@graph':[{'@type':'LearningResource',name:title,description:desc,url,learningResourceType:'Roadmap',inLanguage:'en',
    author:{'@id':B+'about/#mutaz-othman'},publisher:{'@id':B+'#org'}},
    {'@type':'BreadcrumbList',itemListElement:[['Home',''],['Learn','learn/'],[title,'learn/data-center-cooling-roadmap/']].map(([n,u],i)=>({'@type':'ListItem',position:i+1,name:n,item:B+u}))}]};
  const body=ROADMAP.map((m,i)=>`
  <section class="rm" id="${m.id}">
    <div class="rcol rleft">${m.left.map(b=>branch(b,m.title,'left')).join('')}</div>
    <div class="rcol rmid"><button class="rn rspine" type="button" data-id="${m.id}"><span class="rnum">${i+1}</span><span class="rt">${m.title}</span></button>${detail(m)}</div>
    <div class="rcol rright">${m.right.map(b=>branch(b,m.title,'right')).join('')}</div>
  </section>`).join('');
  const html=`${head(title,desc,url,root,`<link rel="stylesheet" href="../roadmap.css">\n<script type="application/ld+json">${JSON.stringify(ld)}</script>`)}
<body>
<header class="sitebar" data-root="${root}" data-page="learn"></header>
<main class="wrap">
  <div class="rhead">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="${root}index.html">Home</a> / <a href="../index.html">Learn</a> / Data Center Cooling Design Roadmap</nav>
    <h1>${title}</h1>
    <p class="lead">Seven steps from the first design inputs to the final tests. Click any step for details.</p>
    <div class="rtools">
      <div class="rkey"><span><i class="k1"></i>Main step</span><span><i class="k2"></i>Design step</span><span><i class="k3"></i>Design option</span></div>
      <label class="rsearch"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="rq" type="search" placeholder="Search: CDU, CFD, hot aisle…" aria-label="Search the roadmap"></label>
    </div>
  </div>
  <div class="rstage" id="rstage"><svg class="rlines" id="rlines" aria-hidden="true"></svg>${body}
  </div>
  <p class="toolfoot" style="padding:0">Screening guidance for engineers; follow the project’s codes, standards and the equipment vendors’ requirements.</p>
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
  const html=`${head(title,desc,url,root,`<style>
.lhead{padding:36px 0 10px}.lhead h1{font-size:clamp(28px,3.6vw,40px);letter-spacing:-.025em;margin:6px 0 8px}.lhead p{margin:0;color:var(--text2);font-size:16px;max-width:62ch}
.lgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px;padding:18px 0 40px}
</style>`)}
<body>
<header class="sitebar" data-root="${root}" data-page="learn"></header>
<main class="wrap">
  <div class="lhead">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="${root}index.html">Home</a> / Learn</nav>
    <h1>Learn</h1>
    <p>Step-by-step roadmaps for designing cooling systems, from the first inputs to commissioning.</p>
  </div>
  <div class="lgrid">
    <a class="card tcard" href="data-center-cooling-roadmap/index.html">
      <div class="thumb" aria-hidden="true">${thumb}</div>
      <div class="tbody"><div class="tmeta"><span class="tag top">Roadmap</span><span>Data Centers</span></div>
        <h3>Data Center Cooling Design Roadmap</h3>
        <p>Seven steps from basis of design to commissioning, with the design rules, deliverables and standards for each.</p>
        <span class="open">Open roadmap →</span></div>
    </a>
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
