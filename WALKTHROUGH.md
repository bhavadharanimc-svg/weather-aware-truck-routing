# Loom walkthrough script (5–7 minutes)

**Opening (20 sec):** “This is Stormline, a weather-aware truck route planner. It compares route alternatives using forecast conditions, estimated arrival times, and the truck's load.”

**Plan a trip (45 sec):** Use the sample Denver, Colorado to Salt Lake City, Utah trip. Select a future departure, enter a load (for example 36,000 lb), choose 25-mile checkpoint spacing, and compare routes.

**Explain the recommendation (60 sec):** Point to the route cards. Explain that the app ranks routes by severe-or-no-travel miles, high-risk miles, average risk, then duration. Mention that no-travel miles are counted with severe miles so a prohibited route is not favored.

**Explore the map (60 sec):** Show all route lines and the risk-colored checkpoint corridor. Select each route and scroll its checkpoint list. Click a checkpoint to show weather values and ETA.

**Forecast slider (60 sec):** Move the slider through +12, +24, and +48 hours. Point out that each checkpoint's weather category, colored map corridor, and displayed arrival time update with the shifted departure.

**Load rule (45 sec):** Replan at a heavier load. Explain that wind 45–54 mph becomes No Travel above 30,000 lb, while wind 35–44 mph becomes Severe above 40,000 lb; ≥55 mph is No Travel for any load.

**Recovery and limitations (60 sec):** Try a misspelled or unknown place to show the error message, then correct it. Explain that OSRM can return fewer than three alternatives and its public route profile is for ordinary driving, not commercial truck restrictions. The weather and ETAs are estimates and are not dispatch or safety guarantees.

**Close (20 sec):** Show the README setup/deploy section and summarize the external providers: OSRM, Open-Meteo, and OpenStreetMap.

## Before recording

- Start the backend and Vite frontend using the README steps.
- Confirm the public API providers respond on the day of recording.
- Do not show passwords, API keys, or private account information.
- Keep the browser window large enough to see the map and route panel together.
