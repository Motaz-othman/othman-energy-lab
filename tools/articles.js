// Articles: writes articles/index.html and articles/<slug>/index.html from the content below (one template).
// Usage: node tools/articles.js   (the sitemap and llms.txt follow automatically at the next npm run build)
const fs=require('fs'), path=require('path');
const ROOT=path.join(__dirname,'..','public'), B='https://www.oenergylab.com/';
// author as shown on every article ("By Eng. Mutaz Othman"): name and profile URL inline, so each page's markup stands on its own
const PERSON={'@type':'Person','@id':B+'about/#mutaz-othman',name:'Mutaz Othman',url:B+'about/'}, ORG={'@id':B+'#org'};
const GA=`<!-- Analytics (GA4 + Vercel): production host only, see /shared/js/analytics.js -->
<script async src="/shared/js/analytics.js"></script>`;
const esc=s=>s.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
const table=(head,rows)=>`<div class="tw"><table><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

const ARTICLES=[
{slug:'how-to-use-cooling-plant-selector', keep:true, date:'2026-11-22', tool:['Cooling Plant Selector','data-centers/cooling-plant/'],
 title:'How to use the Cooling Plant Selector',
 desc:'Guide to the free Cooling Plant Selector: pick a city, set the IT load and loop temperatures, then compare seven cooling plants by energy, water, carbon, pPUE and cost.',
 body:`<p>The <a href="../../data-centers/cooling-plant/">Cooling Plant Selector</a> compares seven cooling plants for a data hall with a liquid cooling loop and an air cooling loop, hour by hour over a full weather year (8,760 hours): air-cooled chillers, alone, with free-cooling dry coolers, or with dry coolers and adiabatic pre-cooling; and water-cooled chillers with cooling towers, adiabatic coolers, hybrid dry coolers and towers, or dry coolers only (no water), each with plate heat exchanger free cooling. It reports cooling electricity, annual PUE and ASHRAE 90.4 MLC, the electrical peak, water use, carbon emissions, and running and initial cost, and recommends one system for each water case: TSE available, TSE limited and no water. This guide walks through the inputs and how to read the results.</p>
<h2>1. Choose the weather</h2>
<p>Pick one of the 33 built-in data center cities in the <b>City</b> tab: Gulf cities (Dubai, Abu Dhabi, Riyadh, Jeddah, Dammam, Manama), major US markets (Northern Virginia, Dallas, Phoenix, Atlanta, Columbus, Silicon Valley, Hillsboro, Reno and others), Europe and Asia-Pacific. Each city loads its airport station's measured typical year (TMYx 2011–2025, 8,760 hours) and its ASHRAE 2025 design conditions. For another site, use the <b>Weather file</b> tab to upload an EPW file or a CSV with hourly dry-bulb and humidity; a sample CSV shows the format.</p>
<h2>2. Enter the data hall load</h2>
<ul><li><b>Cooling load (MW)</b>: the IT load at full output.</li>
<li><b>Frequent load (%)</b>: the load the hall runs at most of the time; annual energy, water and cost use it. Peaks always use 100%.</li>
<li><b>Liquid cooling loop</b>: its share of the load and its supply / return temperatures (default 30 / 40 °C for direct-to-chip cooling).</li>
<li><b>Air cooling loop</b>: supply / return for the fan wall units (default 20 / 30 °C).</li></ul>
<h2>3. Set the design condition (optional)</h2>
<p>The <b>design dry-bulb and wet-bulb</b> are blank by default: the tool then checks two coincident design cases from the ASHRAE extremes, Case A with the extreme dry-bulb and Case B with the extreme wet-bulb. Enter a stricter value, such as an ASHRAE 20-year return period, to replace the extreme.</p>
<h2>4. Adjust the engineering inputs (optional)</h2>
<p>The collapsed sections hold the full basis, all with standard defaults you can override: utility tariffs; chillers (ASHRAE 90.1-2025 Path B COP, unit sizes, the condenser-water warning limit); heat rejection (ASHRAE approaches, fan power); pump heads and fan wall units; environmental impact (grid emission factor, refrigerant); electrical losses; and initial cost rates.</p>
<h2>5. Read the results</h2>
<p>One card per system shows annual electricity, peak power, water and CO₂, with the best value in each row marked. Three cards carry a recommendation, one for each water case: <b>If TSE is available</b> (energy, water, peak power, initial cost and carbon weighed together), <b>If TSE is limited</b> (water counts double) and <b>If there is no water</b> (only dry systems). The tabs below the cards:</p>
<ul><li><b>Systems</b>: the schematic of each plant and its operation by month (free cooling, partial, chiller only) on each loop.</li>
<li><b>Energy &amp; carbon</b>: annual PUE, the ASHRAE 90.4 MLC check and the facility peak, with electricity by component and CO₂ by source.</li>
<li><b>Cost</b>: running cost, initial cost range and payback against air-cooled chillers.</li>
<li><b>Climate</b>: free-cooling potential of the site by month, for dry coolers and for cooling towers.</li></ul>
<h2>6. Export the report</h2>
<p><b>PDF report</b> opens a print-ready A4 report (save it with the browser's Save as PDF). <b>Excel tables</b> downloads the results, the recommendations, your inputs and the monthly operating hours as a workbook.</p>
<h2>Example: a 100 MW data center in Dubai</h2>
<p>At 100% load all year, with 80 MW on the liquid loop and 20 MW on the air loop:</p>
<div class="tw"><table><thead><tr><th>System</th><th>Design peak (MW)</th><th>Electricity (GWh/yr)</th><th>Water (m³/yr)</th><th>Carbon (t CO₂e/yr)</th></tr></thead><tbody><tr><td>Water-cooled chillers + cooling towers + free cooling</td><td>14.2</td><td>72.7</td><td>1,629,980</td><td>37,142</td></tr><tr><td>Hybrid dry coolers and towers + free cooling</td><td>14.2</td><td>77.9</td><td>1,138,317</td><td>38,784</td></tr><tr><td>Adiabatic coolers + free cooling</td><td>20.3</td><td>113.4</td><td>747,562</td><td>54,724</td></tr><tr><td>Air-cooled chillers + dry coolers</td><td>29.8</td><td>127.9</td><td>0</td><td>60,492</td></tr><tr><td>Air-cooled chillers</td><td>29.8</td><td>150.2</td><td>0</td><td>70,920</td></tr></tbody></table></div>
<p>Cooling towers rank first: half the electrical peak of air-cooled chillers and about half the carbon, at the cost of the most water. Where TSE is limited, the hybrid plant saves about 30% of the water for 7% more electricity.</p>`,
 faq:[[`Which cooling system is best for a data center in a hot climate such as Dubai or Riyadh?`,`For a liquid-cooled hall at 30/40 °C, water-cooled chillers with cooling towers and plate heat exchanger free cooling usually rank first: the lowest electricity, MLC and peak power. They use the most water, so where TSE is limited a hybrid dry cooler and tower plant or adiabatic coolers trade some energy for much less water. Air-cooled chillers have the highest electrical peak.`],
  [`How is the ASHRAE 90.4 MLC checked?`,`The annual mechanical load component (cooling energy ÷ IT energy) is compared with the maximum annualized MLC in ASHRAE 90.4-2025 Table 6.5 for the site climate zone and IT size.`],
  [`Why does a humid city use more cooling energy than a hotter dry one?`,`Cooling towers and their free cooling depend on the wet-bulb temperature, not the dry-bulb. A humid city such as Mumbai keeps a high wet-bulb all year, so it gets fewer free-cooling hours than Dubai with its dry winters.`],
  [`How are the carbon emissions calculated?`,`Annual cooling electricity × the local grid emission factor, plus water × the energy to supply it (3.5 kWh/m³ for Gulf desalination) × the grid factor, plus refrigerant leakage × its GWP.`]]},

{slug:'how-to-use-low-carbon-cooling-selector', date:'2026-11-24', tool:['Cooling Plant Selector','data-centers/cooling-plant/'],
 related:[['Cooling Plant Selector: energy, water, peak power and cost of the same plants','data-centers/cooling-plant/'],['Cooling Plant Benchmarks: 33 cities','data-centers/benchmarks/'],['ASHRAE 90.4 MLC: limits by climate zone','articles/ashrae-90-4-mlc/'],['Roadmap step 1: energy and water targets','learn/data-center-cooling-roadmap/step-1-basis-of-design/#targets']],
 title:'How to use the Low-Carbon Cooling Selector',
 desc:'Guide to the free Low-Carbon Cooling Selector: yearly CO₂e of data center cooling from electricity, water and refrigerant leakage, for seven plants or your own data.',
 body:`<p>The <a href="../../data-centers/cooling-plant/">Cooling Plant Selector</a> finds the data center cooling system with the lowest carbon and gives its yearly emissions in tonnes of CO₂ equivalent. It adds three sources: the electricity the cooling plant uses, the energy needed to supply its water, and the refrigerant that leaks from the chillers.</p>
<h2>1. Choose the location</h2>
<p>Pick the city. Its grid emission factor and water supply energy fill in automatically: US cities use the EPA eGRID subregion rates, Sydney the Australian National Greenhouse Accounts factors, other countries Our World in Data / Ember. Type your own values to replace them, for example a green-power contract.</p>
<h2>2. Compare systems or enter your own numbers</h2>
<ul><li><b>Compare systems</b>: enter the cooling load, average load and liquid-cooled share. The tool runs seven cooling plants over the city's measured weather year, the same model as the <a href="../../data-centers/cooling-plant/">Cooling Plant Selector</a>.</li>
<li><b>My own numbers</b>: enter the yearly cooling electricity, water use and refrigerant charge of your system, from the design, a utility bill or the BMS.</li></ul>
<h2>3. Set the refrigerant</h2>
<p>Choose the refrigerant and its yearly leak rate, and the charge per kW for water-cooled and air-cooled chillers. Low-GWP refrigerants such as R-1234ze(E) remove almost all of the leakage share.</p>
<h2>4. Read the results</h2>
<p>One card per system shows its yearly CO₂, lowest first, with a bar split by source. The chart compares the sources side by side, and the table at the bottom lists electricity, water, charge and CO₂ for every system, with the total over the chosen period.</p>`,
 faq:[[`Which part of a cooling system's CO₂ is largest?`,`Electricity, in almost every case: usually 85–99% of the total. Refrigerant leakage can matter with high-GWP refrigerants such as R-134a, and water matters in the Gulf, where desalinated water takes about 3.5 kWh per m³.`],
  [`Where do the grid factors come from?`,`US cities use the EPA eGRID2023 subregion rates; Sydney uses the Australian National Greenhouse Accounts factors (NSW 2025–26); other countries use Our World in Data / Ember, latest year. You can type your own factor, for example a green-power contract.`],
  [`Does it include the IT equipment?`,`No. Only the cooling system: chillers, heat-rejection fans, pumps, CRAH, fan walls and CDUs. IT electricity and UPS losses are not included.`]]},

{slug:'how-to-use-peak-shaving-tank', date:'2026-11-24', tool:['Peak Shaving Tank','data-centers/peak-shaving-tank/'],
 related:[['How to size a chilled-water ride-through tank','articles/ride-through-tank-sizing/'],['Cooling Plant Selector','data-centers/cooling-plant/'],['Cooling towers vs adiabatic vs dry coolers','articles/cooling-towers-vs-adiabatic-vs-dry-coolers/'],['Roadmap step 3: heat rejection plant','learn/data-center-cooling-roadmap/#m3']],
 title:'How to use the Peak Shaving Tank',
 desc:'Guide to the free Peak Shaving Tank: size a chilled-water tank for the rare hottest hours, so the cooling plant and its electrical supply can be rated lower.',
 body:`<p>A cooling plant is rated for the extreme hottest hour at full IT load, a condition that rarely happens. The <a href="../../data-centers/peak-shaving-tank/">Peak Shaving Tank</a> sizes a chilled-water tank that covers those few hours, so the chillers and their electrical supply can be rated lower. The tank recharges during the night.</p>
<h2>1. Choose the weather</h2>
<p>Pick one of the built-in cities, which load the measured hourly year and the ASHRAE design conditions of the main airport, or upload an EPW or CSV weather file.</p>
<h2>2. Enter the load and plant</h2>
<ul><li><b>Cooling load</b>: the chiller capacity at full IT load.</li>
<li><b>Night IT load and hours</b>: the average IT load at night, and when the night starts and ends (19:00 to 07:00 by default). The lower the night load, the faster the tank recharges.</li>
<li><b>Cooling system</b>: air-cooled systems, whose power peaks hardest in the hottest hours.</li>
<li><b>Supply and return</b>: the chilled-water temperatures, which set how much cooling each cubic metre stores.</li></ul>
<h2>3. Set the design temperature</h2>
<p>The tool fills in the recommended design temperature: the lowest one whose tank still recharges safely after the hottest afternoon. Type your own value to test it, or add a margin under the safety settings.</p>
<h2>4. Read the results</h2>
<ul><li><b>Rated power cut</b>: the reduction in the cooling plant's electrical rating, against the plant rated for the extreme.</li>
<li><b>Tank</b>: the volume and the tank size.</li>
<li><b>Recharge time</b> at the night load, and the <b>hours per year</b> the tank works.</li>
<li>The <b>hottest-day chart</b> shows the plant power with and without the tank, and the tank level through the day and night.</li>
<li>A <b>reserve</b> is kept full: it is never used for peak shaving and covers a power changeover or weather hotter than the design.</li>
<li>The <b>typical-year check</b> confirms the tank covers every hour of the measured year.</li></ul>`,
 faq:[[`How much can a chilled-water tank cut the cooling plant rated power?`,`Across the 33 built-in cities, typically 10–17% of the cooling plant rated power for air-cooled chillers, depending on how short and sharp the hottest hours are.`],
  [`Why does recharge time matter?`,`After the hottest afternoon the tank must be full again before the next hot day. If it needs more than about 4 hours at the night load, recharging may not be safe during a heatwave: raise the design temperature or add a standby chiller.`],
  [`Is this the same as a ride-through tank?`,`No. A ride-through tank covers a few minutes of full cooling during a power changeover. A peak shaving tank covers the extreme-weather hours and lets the plant be rated lower. A reserve can be kept full for ride-through.`]]},

{slug:'how-to-use-duct-sizing-calculator', date:'2026-12-14', tool:['Duct Sizing Calculator','hvac/duct-sizing/'],
 related:[['HVAC tools','hvac/'],['How the Data Hall Airflow Simulation works','articles/how-the-airflow-simulation-works/']],
 title:'How to use the Duct Sizing Calculator',
 desc:'Guide to the free Duct Sizing Calculator: size round and rectangular ducts from any two of airflow, friction, velocity and diameter, with ASHRAE equations.',
 caption:'Flow rate and head loss ticked; velocity and diameter calculated (I-P units)',
 body:`<p>A duct has four linked values: <b>flow rate</b>, <b>head loss</b> (friction loss per length), <b>velocity</b> and <b>equivalent diameter</b>. In the <a href="../../hvac/duct-sizing/">Duct Sizing Calculator</a> you tick any two boxes, enter their values, and the calculator works out the other two as you type.</p>
<h2>How to use it</h2>
<ol><li>Enter the air temperature and the elevation (the defaults, 20 °C / 68 °F at sea level, are standard air) and pick the duct material.</li>
<li>Tick and enter the flow rate.</li>
<li>Tick and enter a design head loss (equal-friction method) or a design velocity (velocity method). The equivalent round diameter follows.</li>
<li>For a rectangular duct, enter side A in <b>Duct size</b>: side B gives the same friction, rounded up to 25 mm (1 in). Type side B as well to check a given rectangle. The results list then shows that duct.</li></ol>
<p>Ticking a third box frees the oldest one. The <b>SI / I-P</b> switch in the title bar changes the units.</p>
<h2>Typical design values</h2>
<p>Common starting points for low-pressure comfort and data hall air systems. Project requirements, noise limits and fan power targets come first.</p>
${table(['Duct','Friction rate','Velocity'],[
 ['Supply mains (equal friction)','0.8–1.2 Pa/m (0.10–0.15 in. wg/100 ft)','5–8 m/s (1,000–1,600 fpm)'],
 ['Branches and run-outs','0.65–1.0 Pa/m (0.08–0.12 in. wg/100 ft)','3–5 m/s (600–1,000 fpm)'],
 ['Return ducts','0.65–0.8 Pa/m (0.08–0.10 in. wg/100 ft)','4–6 m/s (800–1,200 fpm)'],
 ['Noise-sensitive rooms','at or below 0.65 Pa/m (0.08 in. wg/100 ft)','below 3.8 m/s (750 fpm) in branches near the room']])}
<p>Sources: ASHRAE Handbook, Fundamentals (Duct Design) and HVAC Applications (Noise and Vibration Control); CIBSE Guide B.</p>
<h2>Equations</h2>
<p>From the ASHRAE Handbook of Fundamentals, Duct Design chapter.</p>
<ul><li>Continuity: <span class="eqi">Q = V × A</span></li>
<li>Darcy-Weisbach friction loss: <span class="eqi">Δp/L = f × (1/D) × ρV²/2</span></li>
<li>Reynolds number: <span class="eqi">Re = ρVD/μ</span>; laminar below 2,300: <span class="eqi">f = 64/Re</span></li>
<li>Colebrook, solved iteratively: <span class="eqi">1/√f = −2 log₁₀( ε/(3.7D) + 2.51/(Re√f) )</span></li>
<li>Rectangular equivalent diameter (Huebscher): <span class="eqi">De = 1.30 (ab)^0.625 / (a+b)^0.25</span>. The friction rate is that of a round duct of diameter De carrying the same airflow. For a rectangle, the results list gives the flow area, fluid velocity and velocity pressure of that equivalent round duct (with the velocity ticked, they stay at that velocity); the actual mean velocity in the rectangle is Q / (a × b).</li>
<li>Velocity pressure: <span class="eqi">Pv = ρV²/2</span></li>
<li>Air: barometric pressure <span class="eqi">p = 101.325 (1 − 2.25577×10⁻⁵ Z)^5.2559</span> kPa, density from the ideal gas law, viscosity from Sutherland's law.</li></ul>
<h2>Duct materials (absolute roughness ε)</h2>
<p>Smooth (PVC, aluminium, stainless) 0.03 mm · galvanized steel (GI) 0.09 mm · galvanized steel (GI) with 0.76 m (2.5 ft) joints 0.15 mm · rough galvanized steel (GI) 0.21 mm · fibrous glass liner or duct board 0.9 mm · rough concrete 3.0 mm · flexible duct, fully extended 3.0 mm · or your own value.</p>
<p><i>Screening-level sizing; confirm with the project specification, the duct construction standard and the fitting data you use.</i></p>`},

{slug:'how-the-airflow-simulation-works', date:'2026-12-16', tool:['Data Hall Airflow Simulation','data-centers/airflow-simulation/'],
 seoTitle:'Data hall airflow simulation method: FFD, RCI, RTI',
 related:[['Liquid Rack Cooling: the liquid-cooled share of the hall','data-centers/rack-cooling/'],['Cooling Plant Selector: the plant behind the fan walls','data-centers/cooling-plant/'],['Duct Sizing Calculator','hvac/duct-sizing/'],['Roadmap step 2: cooling units, distribution and containment','learn/data-center-cooling-roadmap/#m2']],
 updated:'2026-12-19',
 title:'How the Data Hall Airflow Simulation works',
 desc:'How the free Data Hall Airflow Simulation works: rack and containment model, modified FFD solver, RCI and RTI, limits, verification status and a 400 kW example.',
 caption:'Default hall after a run: hot-aisle containment, racks coloured by inlet temperature',
 body:`<p>The <a href="../../data-centers/airflow-simulation/">Data Hall Airflow Simulation</a> builds a 3D model of a fan wall data hall from your inputs and solves the airflow and air temperature with the Fast Fluid Dynamics (FFD) method, an open-source solver for indoor airflow. The C solver is compiled to WebAssembly and runs in a background thread of your browser, so the page stays usable and nothing leaves your computer. This article explains the model, the solver, the results and their limits, with a worked example.</p>
<h2>The model</h2>
<p>The fan wall is one wall of the hall, or two opposite walls (units running and standby are then per side, and the cold aisles stay open at both ends; end doors close the hot aisles only). By default the hall sizes itself to the layout: 3 m from the fan wall to the rows and 1.2 m at the other ends, both adjustable under Advanced, and wide enough for the fan wall units. Each unit has its real width and discharge height (the defaults, 2.2 m wide discharging from 0.1 to 3.6 m, are typical of a fan wall unit of about 10 m³/s; larger units are about 3.0 m and 4.0 m wide for up to about 30 and 40 m³/s). The units stand side by side in the middle of the fan wall and the rest of the wall is solid, so the discharge velocity, and with it the air path near the wall, follows the real unit face. Each running unit is a supply opening with uniform velocity (airflow per unit ÷ opening area) at the supply temperature; standby units are closed. Each rack is a solid block: its front face draws the rack airflow, q = P ÷ (ρ · c<sub>p</sub> · ΔT), from the room, and its back face blows the same airflow back at the area-averaged inlet temperature plus ΔT. This rack model follows Han, Tian, VanGilder, Zuo and Faulkner (2021). The air returns through the ceiling above each hot aisle, with or without containment, and never next to the fan wall, so the supply air must pass the racks before it can leave. Containment panels are thin solid walls with a share of their area left open for leakage (2, 5 or 10 %). Leakage through missing blanking panels and cable gaps inside the racks is set by the same level: 2, 5 or 10 % of the rack airflow is exhaust air drawn back to the server intakes, which raises the server intake by about 0.2, 0.6 or 1.3 K above the air in front of the rack. Building columns and overhead cable trays can be added as solid blocks. The unit failure option switches off one running unit on the first fan wall and either starts a standby unit or leaves it off, to check N+1.</p>
<h2>Pressure</h2>
<p>For each rack the tool reports the pressure difference from the cold side (in front) to the hot side (behind), averaged over the rack face, and can colour the racks by it. With containment the cold side must stay above the hot side; where it does not, hot air is pushed back through gaps and blanking panels, and the tool says so. Fan walls are usually controlled on this difference with a small positive setpoint of a few pascals. Racks more than about 20 m from the nearest fan wall get a note that the screening model is less certain there; this is a rule of thumb for model confidence, not a design limit for fan wall throw.</p>
<h2>Solver</h2>
<p>FFD solves the Navier–Stokes equations step by step with buoyancy (Boussinesq, reference temperature T<sub>sup</sub> + ΔT/2) and a zero-equation turbulence model (Chen; a constant eddy-viscosity model can be chosen for comparison). For this tool the solver is modified: the pressure step is solved to convergence, and the temperature transport is replaced by coupled advection and turbulent diffusion in conservative sub-steps, which closes the energy balance (the original steps lost or created part of the rack heat). Any validation applies to this modified version, not to the original FFD program. The run stops when every rack inlet temperature changes by less than 0.1 K over 200 steps, the supply and return airflows balance within 1 % and the return air carries the IT load within 2 %; otherwise the results are flagged "not converged". Every run shows two automatic checks in the solver panel, each pass/fail at 2 %: the energy balance (rack heat against the supply-to-return enthalpy rise) and the mass balance (supply against return airflow). <b>Grid check</b> runs the Quick and Fine grids side by side and warns if a rack inlet changes by more than 1 K.</p>
<h2>Results</h2>
<p>Rack inlet temperature is the area average over each rack front. Return temperature is flow-weighted over the returns. From these come RCI HI and RCI LO (Herrlin), RTI, recirculation per rack, r = (T<sub>in</sub> − T<sub>sup</sub>) ÷ (T<sub>in</sub> + ΔT − T<sub>sup</sub>), and bypass, b = (T<sub>out</sub> − T<sub>ret</sub>) ÷ (T<sub>out</sub> − T<sub>sup</sub>) with T<sub>out</sub> the mean rack exhaust temperature. The verdict compares every inlet with the ASHRAE class you choose.</p>
<h2>Limits</h2>
<p>The grid is coarse (0.5 m on Quick), so gaps, cable cut-outs and blanking panels are represented as averaged openings, not drawn one by one. Walls, floor and ceiling are adiabatic and there are no heat sources other than the racks. Results are for concept and schematic design. Screening model – verify detailed design with full CFD.</p>
<h2>Assumptions</h2>
<ul>
  <li>Supply air leaves each running fan wall unit evenly over its face (unit width × discharge height), at the supply temperature, without the individual fan jets or grille; standby units are closed.</li>
  <li>Every rack draws q = P ÷ (ρ · c<sub>p</sub> · ΔT) and heats it by ΔT; there is no rack-level fan curve or pressure dependence.</li>
  <li>Returns are ceiling outlets above each hot aisle, never next to the fan wall.</li>
  <li>Containment leakage: 2, 5 or 10 % of the containment panel area is open (low, medium, high).</li>
  <li>Blanking-panel leakage: 2, 5 or 10 % of the rack exhaust recirculates inside each rack back to the server intakes (low, medium, high), raising the server intake by about 0.2, 0.6 or 1.3 K at ΔT 12 K.</li>
  <li>Walls, floor and ceiling are adiabatic; the racks are the only heat source.</li>
  <li>Rack pressure difference comes from the solver pressure field on a coarse grid; read it as a trend (which racks, which sign), not as a setpoint to within 1 Pa.</li>
  <li>Air density follows the supply temperature and site altitude; buoyancy uses the Boussinesq approximation.</li>
</ul>

<h2>Worked example (U.S. units)</h2>
<p>The default inputs are a 33.5 × 43.3 ft hall (10.2 × 13.2 m, sized to the layout) with a 13.1 ft (4.0 m) ceiling and a return plenum. Four rows of ten racks, 10 kW each (400 kW), run at a server air temperature rise of 21.6 °F (12 K). Three fan wall units run and one is on standby, each supplying 21,190 cfm (10 m³/s) at 68 °F (20 °C). The hot aisles are contained, leakage is medium, and the limits are ASHRAE A1.</p>
<div class="tw"><table>
  <thead><tr><th>Step</th><th>Value</th></tr></thead>
  <tbody>
    <tr><td>Air density at 68 °F, sea level</td><td>0.0752 lb/ft³ (1.204 kg/m³)</td></tr>
    <tr><td>Airflow per rack, q = P ÷ (ρ · c<sub>p</sub> · ΔT)</td><td>1,458 cfm (0.688 m³/s)</td></tr>
    <tr><td>Airflow needed, 40 racks</td><td>58,310 cfm (27.5 m³/s)</td></tr>
    <tr><td>Airflow supplied, 3 units</td><td>63,570 cfm (30 m³/s)</td></tr>
    <tr><td>Airflow ratio</td><td>1.09</td></tr>
  </tbody>
</table></div>

<h2>Verification and validation status</h2>
<p>Numerical verification of the default hall was completed on 18 December 2026: a time-step study, a three-grid study at a constant step and a convergence assessment. Every run reports its energy and mass balance, each pass or fail at 2 %. Automated tests cover the grid, the boundary conditions, conservation, the result metrics and the exports. With the default inputs on the Quick grid, the run converges in 250 steps with RCI HI and RCI LO of 100 % and RTI of 92 % (checked 19 December 2026).</p>
<p>The tool has <b>not yet been validated against measurements</b>. Two comparison cases are planned: Wibron, Ljung and Lundström (2018), a data center CFD model with validating experiments, and Kuzay et al. (2022), a numerical and experimental dataset for a retrofitted data center. Until that comparison is published it is a screening model: verify detailed design with full CFD.</p>

<h2>References</h2>
<ul>
  <li>Fast Fluid Dynamics (FFD) program, Purdue University / University of Miami, distributed with the LBNL Modelica Buildings Library.</li>
  <li>Han, Tian, VanGilder, Zuo and Faulkner (2021), Energy and Buildings 230, 110599: the rack model.</li>
  <li>Herrlin: the Rack Cooling Index (RCI HI and RCI LO).</li>
  <li>Tozer, Kurkjian and Salim (2009): bypass from the return temperature.</li>
  <li>ASHRAE thermal guidelines for data processing environments: the A1 and A2 inlet ranges.</li>
  <li>E. Wibron, A.-L. Ljung, T. S. Lundström, “Computational Fluid Dynamics Modeling and Validating Experiments of Airflow in a Data Center”, Energies 11(3), 644, 2018.</li>
  <li>M. Kuzay et al., “Numerical and experimental dataset for a retrofitted data center”, Data in Brief 45, 108587, 2022.</li>
</ul>`},
{slug:'ride-through-tank-sizing', date:'2026-11-22', tool:['Ride-Through Tank','data-centers/ride-through-tank/'],
 seoTitle:'How to size a ride-through chilled-water tank',
 related:[['How to use the Peak Shaving Tank','articles/how-to-use-peak-shaving-tank/'],['Liquid Rack Cooling: how long racks survive a CDU pump trip','data-centers/rack-cooling/'],['Cooling Plant Selector','data-centers/cooling-plant/'],['Roadmap step 4: calculations and verification','learn/data-center-cooling-roadmap/#m4']],
 title:'How to size a chilled-water ride-through tank for a data center',
 desc:'How to size a chilled-water ride-through tank for a data center: the equation, a worked 20 MW example, recommended ride-through times and what must be on UPS.',
 body:`<p>When the grid fails, the generators start within seconds, but the chillers need minutes to restart and reach full capacity. A chilled-water ride-through tank carries the cooling load through that gap. This article shows how to size it; the free <a href="../../data-centers/ride-through-tank/">Ride-Through Tank</a> tool does the calculation for any load.</p>
<h2>The equation</h2>
<p>The tank stores cooling as the temperature difference between the chilled-water supply and return:</p>
<p class="eq">Volume (m³) = Load (kW) × time (h) × 3,600 / (4,180 × ΔT × η) × (1 + margin)</p>
<ul><li><b>4,180 kJ/m³·K</b>: the heat capacity of water.</li>
<li><b>ΔT</b>: supply / return difference, e.g. 10 K for a 30 / 40 °C loop.</li>
<li><b>η</b>: tank efficiency, about 85% for a well-stratified tank (mixing at the thermocline).</li>
<li><b>Margin</b>: 20% is a reasonable allowance.</li></ul>
<h2>Worked example: 20 MW for 10 minutes</h2>
<p>Cooling to store = 20,000 kW × 10 / 60 h = 3,333 kWh. Net volume = 3,333 × 3,600 / (4,180 × 10 × 0.85) = 338 m³. With a 20% margin: about <b>405 m³</b>.</p>
<h2>How many minutes?</h2>
${table(['Step','Typical time'],[['Generator start and transfer (NFPA 110 Level 1: power within 10 s)','10–30 s'],['Loads restored in stages: pumps first, then chillers','30–60 s'],['Chiller restart to full capacity, quick-restart chillers','3–5 min'],['Chiller restart to full capacity, standard chillers','10–15 min']])}
<p>Design for about <b>10 minutes</b> with quick-restart chillers, <b>15–20 minutes</b> with standard chillers, and <b>15 minutes</b> for Tier IV or liquid cooling with little thermal mass. The margin covers a generator that does not sync at the first attempt or chillers restarted one after another.</p>
<h2>Tank shape</h2>
<p>Stratification works best when the tank is tall: a height of 1 to 4 times the diameter, up to the site height limit (often about 15 m). Larger volumes are split into equal tanks.</p>
<h2>What must be on UPS</h2>
<p>The chilled-water pumps and the CDUs or air handlers must run on UPS, or the tank cannot deliver its cooling. With liquid cooling the racks hold very little heat: even 30–60 seconds without flow can trip the IT, so continuous circulation matters as much as the tank volume.</p>`,
 faq:[[`How big a tank do I need to ride through a chiller restart?`,`For a 20 MW load, 10 minutes, a 10 K supply/return difference and 85% tank efficiency: 3,333 kWh of cooling, 338 m³ net, about 405 m³ with a 20% margin.`],
  [`How many minutes of ride-through should a data center tank give?`,`About 10 minutes with quick-restart chillers (typical data center specification), 15–20 minutes with standard chillers, and 15 minutes for Tier IV or liquid cooling with little thermal mass.`],
  [`What else must be on UPS?`,`The chilled-water pumps and the CDUs or air handlers, or the tank cannot deliver its cooling during the gap.`]]},

{slug:'ashrae-90-4-mlc', date:'2026-11-22', tool:['Cooling Plant Selector','data-centers/cooling-plant/'],
 seoTitle:'ASHRAE 90.4 MLC limits by climate zone',
 related:[['Cooling towers vs adiabatic vs dry coolers','articles/cooling-towers-vs-adiabatic-vs-dry-coolers/'],['Cooling Plant Benchmarks: 33 cities','data-centers/benchmarks/'],['Carbon footprint of data center cooling','articles/how-to-use-low-carbon-cooling-selector/'],['Roadmap step 1: energy and water targets','learn/data-center-cooling-roadmap/step-1-basis-of-design/#targets']],
 title:'ASHRAE 90.4 MLC explained, with the limits by climate zone',
 desc:'What the ASHRAE 90.4 mechanical load component (MLC) is, how to calculate it, and the maximum annualized MLC by climate zone from ASHRAE 90.4-2025 Table 6.5.',
 body:`<p>ASHRAE Standard 90.4, the energy standard for data centers, limits how much energy the cooling plant may use per unit of IT energy. That ratio is the <b>mechanical load component (MLC)</b>.</p>
<h2>Definition</h2>
<p class="eq">Annualized MLC = annual mechanical (cooling) energy ÷ annual IT energy</p>
<p>Mechanical energy covers the chiller compressors, heat-rejection fans, pumps and the air handlers or CDUs. An MLC of 0.06 means 0.06 kWh of cooling energy per kWh of IT energy.</p>
<h2>Maximum annualized MLC (ASHRAE 90.4-2025, Table 6.5)</h2>
${table(['Climate zone','ITE > 300 kW','ITE ≤ 300 kW'],[['0A','0.29','0.37'],['0B','0.32','0.41'],['1A','0.30','0.37'],['1B','0.31','0.39'],['2A','0.27','0.35'],['2B','0.20','0.33'],['3A','0.24','0.33'],['3B','0.20','0.33'],['3C','0.17','0.27'],['4A','0.21','0.33'],['4B','0.17','0.29'],['4C','0.17','0.27'],['5A','0.19','0.34'],['5B','0.17','0.30'],['5C','0.17','0.29'],['6A','0.19','0.31'],['6B','0.17','0.31'],['7','0.17','0.31'],['8','0.15','0.32']])}
<p>Climate zones follow ASHRAE Standard 169. Dubai and Riyadh are hot-dry zones (0B and 1B); Mumbai and Singapore are hot-humid (0A).</p>
<h2>Typical values</h2>
<p>For a 20 MW hall with a 30 / 40 °C liquid loop, water-cooled chillers with cooling towers and free cooling reach an annual MLC of about 0.04–0.07 across hot and temperate cities: well under the limits. Air-cooled chillers without free cooling in a hot climate are typically 0.15–0.17. Liquid cooling at warm supply temperatures is what makes low MLC possible: more free-cooling hours and a smaller chiller lift.</p>
<h2>Screening versus compliance</h2>
<p>The <a href="../../data-centers/cooling-plant/">Cooling Plant Selector</a> checks the annual MLC of every option against the limit for the city's climate zone. It is a screening check; a formal compliance calculation follows the 90.4 procedure for load points and weather data.</p>`},

{slug:'cooling-towers-vs-adiabatic-vs-dry-coolers', date:'2026-11-22', tool:['Cooling Plant Selector','data-centers/cooling-plant/'],
 seoTitle:'Cooling towers vs adiabatic vs dry coolers',
 related:[['ASHRAE 90.4 MLC: limits by climate zone','articles/ashrae-90-4-mlc/'],['Cooling Plant Benchmarks: 33 cities','data-centers/benchmarks/'],['Carbon footprint of data center cooling','articles/how-to-use-low-carbon-cooling-selector/'],['Roadmap step 3: heat rejection plant','learn/data-center-cooling-roadmap/#m3']],
 title:'Cooling towers vs adiabatic coolers vs dry coolers for data centers in hot climates',
 desc:'Cooling towers, adiabatic coolers, dry coolers and hybrid plants for hot-climate data centers: free cooling, peak power, energy, water and carbon, with a Dubai example.',
 body:`<p>The heat-rejection equipment sets the condenser water temperature, and with it the chiller efficiency, the free-cooling hours and the electrical peak. In hot climates the choice is mainly between energy and water.</p>
<h2>How close each one gets</h2>
${table(['Equipment','Water out at the ASHRAE 90.1-2025 rating point','Depends on'],[['Cooling towers','wet-bulb + 5.56 K','wet-bulb'],['Adiabatic coolers (pads on)','wet-bulb + 11.1 K','wet-bulb, pads above about 24 °C'],['Dry coolers','dry-bulb + 5.56 K','dry-bulb'],['Hybrid (dry coolers then towers in series)','dry coolers alone in cool weather, towers above','both']])}
<p>A cooling tower cools water by evaporation, so it can reach close to the wet-bulb, which in a hot desert is 15–20 K below the dry-bulb. That is why towers give the lowest condenser water, the smallest chiller lift and the most free-cooling hours.</p>
<h2>Example: 100 MW in Dubai, 100% load all year</h2>
${table(['System','Design peak (MW)','Electricity (GWh/yr)','Water (m³/yr)','Carbon (t CO₂e/yr)'],[
 ['Cooling towers + free cooling','14.2','72.7','1,629,980','37,142'],
 ['Hybrid dry coolers + towers','14.2','77.9','1,138,317','38,784'],
 ['Adiabatic coolers','20.3','113.4','747,562','54,724'],
 ['Air-cooled chillers + dry coolers','29.8','127.9','0','60,492'],
 ['Air-cooled chillers','29.8','150.2','0','70,920']])}
<ul><li><b>Towers</b> win on energy, peak and carbon, but use the most water: in the Gulf that water is desalinated, which adds its own energy and carbon.</li>
<li><b>Hybrid</b> keeps the tower peak and saves about 30% of the water in Dubai, more in milder climates.</li>
<li><b>Adiabatic coolers</b> use less than half the water of towers, but their condenser water runs about 5.5 K warmer; on the most humid Gulf hours it can pass 43 °C, above the standard chiller range.</li>
<li><b>Dry coolers</b> need no water, but in Dubai they free-cool only in the cooler months and the air-cooled chillers set a high peak.</li></ul>
<h2>Humidity matters more than heat</h2>
<p>Towers and adiabatic coolers follow the wet-bulb. A humid city such as Mumbai, though cooler than Dubai, gets fewer free-cooling hours because its wet-bulb stays high all year. Compare any city in the <a href="../../data-centers/cooling-plant/">Cooling Plant Selector</a>.</p>`},

{slug:'gb300-nvl72-liquid-cooling', date:'2026-11-22', tool:['Liquid Rack Cooling','data-centers/rack-cooling/'],
 seoTitle:'NVIDIA GB300 NVL72 liquid cooling requirements',
 related:[['How to size a chilled-water ride-through tank','articles/ride-through-tank-sizing/'],['Cooling Plant Selector: a 30 / 40 °C liquid loop plant','data-centers/cooling-plant/'],['Data Hall Airflow Simulation: the air-cooled share','data-centers/airflow-simulation/'],['Roadmap step 2: cooling units, including direct-to-chip liquid cooling','learn/data-center-cooling-roadmap/#m2']],
 title:'NVIDIA GB300 NVL72 liquid cooling: coolant flow, supply temperature and minimum flow',
 desc:'What an NVIDIA GB300 NVL72 rack needs from liquid cooling: about 135 kW, 90% to liquid, 25–45 °C supply, 59–177 L/min of coolant, safe minimum flow and CDU response.',
 body:`<p>The NVIDIA GB300 NVL72 is a rack-scale system of 72 GPUs cooled directly by liquid. Designing the facility water and the CDU loop starts from what one rack needs.</p>
<h2>Key figures per rack</h2>
${table(['Item','Value'],[['Thermal design power','135 kW, up to about 155 kW peak'],['Heat to liquid','about 90%; the rest to air'],['Coolant supply temperature','25–45 °C (ASHRAE W45 class)'],['Coolant flow','about 59 L/min at 25 °C supply up to 177 L/min at 45 °C supply'],['Coolant return','held at about 55 °C']])}
<p>Source: <a href="https://lenovopress.lenovo.com/lp2357-lenovo-nvidia-gb300-nvl72-rack-scale-ai" rel="noopener">Lenovo GB300 NVL72 product guide</a>.</p>
<h2>Why the flow rises with supply temperature</h2>
<p>The required flow follows the heat balance: flow = heat to liquid ÷ (density × specific heat × (maximum return − supply)). With the return held near 55 °C, a 45 °C supply leaves only a 10 K rise, so the flow is three times that at 25 °C. A warmer supply saves energy at the plant (more free cooling, lower chiller lift) at the cost of more pumping.</p>
<h2>Minimum flow and the CDU response</h2>
<p>Variable-flow control saves pump energy at idle, but the racks hold very little coolant. If the load jumps from idle to full power, the coolant heats up until the CDU pump ramps up and its control valve opens. The safe minimum flow is the lowest idle flow from which that jump does not push the return past its limit, and never below the vendor minimum. A small buffer tank on the CDU loop can cover the response gap; beyond that, a bigger tank only lowers the supply temperature rise.</p>
<h2>Pump trip</h2>
<p>If the CDU pump stops, the coolant reaches its limit within seconds. Run the standby CDU pump in parallel with automatic changeover, and keep the CDUs and facility pumps on UPS.</p>
<p>The <a href="../../data-centers/rack-cooling/">Liquid Rack Cooling</a> tool calculates the flow, safe minimum flow, minimum buffer tank and pump-trip time for the GB300 NVL72 and other GPU and CPU platforms.</p>`,
 faq:[[`What coolant flow does an NVIDIA GB300 NVL72 rack need?`,`About 59 L/min at 25 °C supply up to 177 L/min at 45 °C supply, holding the return at about 55 °C (Lenovo GB300 NVL72 data), plus the operating margin.`],
  [`What is the safe minimum flow at idle?`,`The lowest idle flow from which a jump to rated power does not push the coolant return past its limit before the VFD pump ramps up; never below the vendor minimum flow.`],
  [`Do I need a buffer tank on the CDU loop?`,`Only if the water in the CDU and its pipes cannot cover the time the control valve and pump take to respond. Beyond that minimum, a bigger tank only lowers the supply temperature rise.`],
  [`What happens if the CDU pump trips?`,`The racks hold very little heat: the coolant reaches its limit within seconds, so the standby CDU pump should run in parallel with automatic changeover.`]]},
];

const head=(title,desc,url,ld,root)=>`<!DOCTYPE html>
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
<meta property="og:type" content="article">
<meta property="og:site_name" content="Othman Energy Lab">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="https://www.oenergylab.com/shared/img/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<link rel="canonical" href="${url}">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="${root}shared/css/base.css">
<link rel="stylesheet" href="${root}shared/css/theme-eng.css?v=8">
<style>
.art{max-width:76ch;padding:36px 0 24px}
.art h1{font-size:clamp(26px,3.4vw,38px);line-height:1.15;letter-spacing:-.02em;margin:6px 0 10px}
.art .meta{font-size:13px;color:var(--muted);margin:0 0 22px}
.art h2{font-size:21px;margin:28px 0 8px}
.art p,.art li{font-size:16px;line-height:1.65;color:var(--text2)}
.art ul{padding-left:20px}
.art .eq{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:14.5px;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:10px 14px;color:var(--text)}
.art .tw{overflow-x:auto;margin:10px 0}
.art table{border-collapse:collapse;width:100%;font-size:14px}
.art th,.art td{border-bottom:1px solid var(--border);padding:7px 8px;text-align:left;vertical-align:top}
.art th{background:var(--surface)}
.art .eqi{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:14px;background:var(--surface);border:1px solid var(--border);border-radius:4px;padding:1px 6px;color:var(--text);overflow-wrap:anywhere}
.art ol{padding-left:22px}
.art .cta{margin:28px 0 8px}
.art a:not(.btn),.alist a{color:var(--brand-ink)}
.art a:not(.btn):hover{text-decoration-thickness:2px}
.alist{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px;padding:8px 0 40px}
.artpic{margin:18px 0 10px}.artpic img{display:block;width:100%;max-height:260px;object-fit:cover;border-radius:14px;filter:saturate(.85) brightness(1.03)}.artpic figcaption{font-size:11.5px;color:var(--muted);margin-top:6px}.artpic figcaption a{color:inherit}
.photo{height:140px;overflow:hidden;background:var(--bg)}.photo img{display:block;width:100%;height:100%;object-fit:cover;filter:saturate(.85) brightness(1.04);transition:transform .4s ease}a:hover>.photo img{transform:scale(1.04)}
.alist .acard2{padding:0;overflow:hidden;display:flex;flex-direction:column}.alist .acard2 .ab{padding:16px 20px 20px}
.alist a.acard2:hover{transform:translateY(-3px);border-color:var(--brand)}
.alist .card{text-decoration:none;display:block}
.alist h2{font-size:19px;margin:0 0 6px;color:var(--text)}
.alist p{margin:0;color:var(--text2);font-size:14.5px;line-height:1.55}
</style>
<meta name="author" content="Mutaz Othman">
<script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org','@graph':ld})}</script>
</head>`;

// ---------- photos: one per article (Wikimedia Commons; licence and author credited on the article) ----------
const PHOTO={"how-to-use-cooling-plant-selector":{"src":"https://commons.wikimedia.org/wiki/File:Chiller_in_a_large_commercial_building,_Brisbane.jpg","lic":"CC BY-SA 4.0","artist":"Kgbo"},"how-to-use-low-carbon-cooling-selector":{"src":"https://commons.wikimedia.org/wiki/File:Power_County_Wind_Farm_002.jpg","lic":"Public domain","artist":"ENERGY.GOV"},"how-to-use-peak-shaving-tank":{"src":"https://commons.wikimedia.org/wiki/File:Thermal_Storage_Tanks_(9806162026).jpg","lic":"CC BY 2.0","artist":"NAVFAC"},"ride-through-tank-sizing":{"src":"https://commons.wikimedia.org/wiki/File:Power_generator_of_a_hospital_data_center.jpg","lic":"CC0","artist":"Mikael Häggström"},"ashrae-90-4-mlc":{"src":"https://commons.wikimedia.org/wiki/File:Datacenter_Server_Racks_(22370909788).jpg","lic":"CC BY 2.0","artist":"Carl Lender"},"cooling-towers-vs-adiabatic-vs-dry-coolers":{"src":"https://commons.wikimedia.org/wiki/File:Induced_Draft_Cooling_Tower_for_HVAC.jpg","lic":"CC BY-SA 4.0","artist":"Aloofmanish"},"gb300-nvl72-liquid-cooling":{"src":"https://commons.wikimedia.org/wiki/File:U.S._Department_of_Energy_-_Science_-_477_021_010_(9444538061).jpg","lic":"Public domain","artist":"U.S. Department of Energy"}};
// the article picture sits near the top: it is usually the largest paint, so it loads at once
const pic=(a,root)=>`<img src="${root}shared/img/articles/${a.slug}.jpg" alt="" fetchpriority="high" decoding="async">`;
const credit=a=>{ const p=PHOTO[a.slug]; if(a.caption) return a.caption; return p?`Photo: <a href="${p.src}" rel="noopener">${p.artist}</a>, ${p.lic}, via Wikimedia Commons`:''; };
// reading time, group and tool illustration: the same rules as the home page (src/lib/home/content.mjs)
const CUR=JSON.parse(fs.readFileSync(path.join(__dirname,'..','src','data','home-curation.json'),'utf8'));
const words=h=>h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g,' ').replace(/<[^>]+>/g,' ').replace(/&[a-z#0-9]+;/gi,' ').replace(/\s+/g,' ').trim().split(' ').length;
const minutesOf=html=>Math.max(1,Math.round(words((html.match(/<article[\s\S]*?<\/article>/)||[html])[0].replace(/<aside class="atool"[\s\S]*?<\/aside>/g,' '))/200));
const groupOf=a=>{ const c=(CUR.articles||{})[a.slug]||{}, t=CUR.tools['/'+a.tool[1]]||{}; return c.group||t.group||CUR.areaGroups[a.tool[1].split('/')[0]]||'Data centers'; };
const toolImg=a=>{ const slug=a.tool[1].split('/').filter(Boolean).pop(); for(const e of ['svg','webp']) if(fs.existsSync(path.join(ROOT,'shared','img','tools',slug+'.'+e))) return '/shared/img/tools/'+slug+'.'+e; return '/shared/img/tools/tool.svg'; };
// thumbnail proportions (WebP header): very wide screenshots are shown whole, photos are cropped
const webpSize=f=>{ try{ const b=fs.readFileSync(f), k=b.toString('ascii',12,16);
  if(k==='VP8 ') return [b.readUInt16LE(26)&0x3fff,b.readUInt16LE(28)&0x3fff];
  if(k==='VP8L'){ const v=b.readUInt32LE(21); return [(v&0x3fff)+1,((v>>14)&0x3fff)+1]; }
  if(k==='VP8X') return [1+b.readUIntLE(24,3),1+b.readUIntLE(27,3)]; }catch(e){} return null; };
const wideThumb=a=>{ const z=webpSize(path.join(ROOT,'shared','img','articles','thumb',a.slug+'.webp')); return !!z&&z[0]/z[1]>2.4; };
// the engineering tool used in the article, under the title (the closing button stays at the end)
const toolBox=(a,root)=>`<aside class="atool" aria-label="Tool used in this article"><img src="${toolImg(a)}" alt="" width="76" height="48"><div><span>Tool used in this article</span><a href="${root}${a.tool[1]}">${a.tool[0]}</a></div><a class="btn" href="${root}${a.tool[1]}">Open tool →</a></aside>`;
const crumbs=list=>({'@type':'BreadcrumbList',itemListElement:list.map(([name,url],i)=>({'@type':'ListItem',position:i+1,name,item:B+url}))});

for(const a of ARTICLES){
  if(a.keep) continue;   // page edited by hand after generation: listed, never rewritten
  const url=`${B}articles/${a.slug}/`, root='../../';
  const ld=[{'@type':'TechArticle',headline:a.title,description:a.desc,url,mainEntityOfPage:url,datePublished:a.date,dateModified:a.updated||a.date,inLanguage:'en',
    author:PERSON,publisher:ORG,image:`${B}shared/img/articles/${a.slug}.jpg`,about:{'@type':'WebApplication',name:a.tool[0],url:B+a.tool[1]}},
    crumbs([['Home',''],['Articles','articles/'],[a.title,`articles/${a.slug}/`]])];
  if(a.faq) ld.push({'@type':'FAQPage',mainEntity:a.faq.map(([q,ans])=>({'@type':'Question',name:q,acceptedAnswer:{'@type':'Answer',text:ans.replace(/<[^>]+>/g,'')}}))});
  const faqHtml=a.faq?`<h2>Frequently asked questions</h2>\n${a.faq.map(([q,ans])=>`<h3>${q}</h3>\n<p>${ans}</p>`).join('\n')}\n`:'';
  // related engineering resources: visible links to the tool family, articles and the matching roadmap step
  const relHtml=a.related?`<h2>Related</h2>\n<ul class="related">\n${a.related.map(([l,h])=>`  <li><a href="${root}${h}">${l}</a></li>`).join('\n')}\n</ul>\n`:'';
  const fmtDate=d=>new Date(d).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
  const html=`${head(a.seoTitle||a.title,a.desc,url,ld,root)}
<body>
<header class="sitebar" data-root="${root}" data-page="articles"></header>
<main class="wrap">
<article class="art">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="${root}">Home</a> / <a href="../">Articles</a></nav>
  <h1>${a.title}</h1>
  <p class="meta">By <a href="${root}about/#founder">Eng. Mutaz Othman</a> · ${fmtDate(a.date)}${a.updated?` · updated ${fmtDate(a.updated)}`:''}</p>
  ${toolBox(a,root)}
  <figure class="artpic">${pic(a,root)}<figcaption>${credit(a)}</figcaption></figure>
${a.body}
${faqHtml}${relHtml}  <p class="cta"><a class="btn primary" href="${root}${a.tool[1]}">Open the ${a.tool[0]} →</a></p>
</article>
</main>
<footer class="sitefoot" data-root="${root}"></footer>
<script src="${root}shared/js/site.js"></script>
</body>
</html>
`;
  fs.mkdirSync(path.join(ROOT,'articles',a.slug),{recursive:true});
  fs.writeFileSync(path.join(ROOT,'articles',a.slug,'index.html'),html);
}
// index of articles
{
  const url=B+'articles/', root='../', title='Articles', desc='Worked-example guides: data center cooling plants, ride-through and peak shaving tanks, ASHRAE 90.4 MLC, liquid-cooled GPU racks, airflow simulation and duct sizing.';
  const ld=[{'@type':'CollectionPage',name:'Articles',url,description:desc,publisher:ORG,author:PERSON,hasPart:ARTICLES.map(a=>({'@type':'TechArticle',headline:a.title,url:`${B}articles/${a.slug}/`}))},crumbs([['Home',''],['Articles','articles/']])];
  // reading time and topic of each article, from its published page (the hand-kept ones included)
  const meta={}; for(const a of ARTICLES){ const h=fs.readFileSync(path.join(ROOT,'articles',a.slug,'index.html'),'utf8'); meta[a.slug]={minutes:minutesOf(h),group:groupOf(a)}; }
  const groups=(CUR.groups||[]).filter(g=>ARTICLES.some(a=>meta[a.slug].group===g)).concat([...new Set(ARTICLES.map(a=>meta[a.slug].group))].filter(g=>!(CUR.groups||[]).includes(g)));
  const html=`${head('Data center cooling and HVAC articles',desc,url,ld,root).replace('</head>','<link rel="stylesheet" href="../shared/css/directory.css">\n</head>')}
<body>
<header class="sitebar" data-root="${root}" data-page="articles"></header>
<main class="wrap">
<div class="art ahead">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="${root}">Home</a> / Articles</nav>
  <h1>Articles</h1>
  <p class="lead">Practical, code-based guides on data center cooling, each linked to a free tool. By <a href="${root}about/#founder">Eng. Mutaz Othman</a>.</p>
</div>
<div class="dbar">
  <div class="dtabs" role="group" aria-label="Topic"><button type="button" data-group="" aria-pressed="true">All topics</button>${groups.map(g=>`<button type="button" data-group="${g}" aria-pressed="false">${g}</button>`).join('')}</div>
  <div class="dtype"><span id="total" role="status">${ARTICLES.length} articles</span></div>
</div>
<div class="alist2">
${ARTICLES.map(a=>{ const m=meta[a.slug]; return `  <article class="arow" data-group="${m.group}"><a class="arl" href="${a.slug}/"><img class="athumb${wideThumb(a)?' wide':''}" src="../shared/img/articles/thumb/${a.slug}.webp" alt="" width="132" height="88" loading="lazy" decoding="async"><span class="ag">${m.group} · ${m.minutes} min read</span><strong>${a.title}</strong><span class="ad">${esc(a.desc)}</span></a><a class="atl" href="${root}${a.tool[1]}">Tool: ${a.tool[0]} →</a></article>`; }).join('\n')}
</div>
<script>(()=>{const t=[...document.querySelectorAll('.dtabs button')],r=[...document.querySelectorAll('.arow')],n=document.getElementById('total');
function go(g,push){t.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.group===g)));let c=0;r.forEach(x=>{const on=!g||x.dataset.group===g;x.hidden=!on;c+=on});n.textContent=c+' article'+(c===1?'':'s');
if(push){const u=new URL(location.href);if(g)u.searchParams.set('topic',g);else u.searchParams.delete('topic');history.replaceState(history.state,'',u.pathname+u.search+u.hash)}}
t.forEach(b=>b.addEventListener('click',()=>go(b.dataset.group,true)));const q=new URLSearchParams(location.search).get('topic');if(t.some(b=>b.dataset.group===q))go(q,false)})();</script>
</main>
<footer class="sitefoot" data-root="${root}"></footer>
<script src="${root}shared/js/site.js"></script>
</body>
</html>
`;
  fs.writeFileSync(path.join(ROOT,'articles','index.html'),html);
}
// the home page (src/pages/index.astro) lists the articles itself at build time, from articles/<slug>/index.html
module.exports=ARTICLES;
if(require.main===module) console.log(`articles: ${ARTICLES.length} + index`);
