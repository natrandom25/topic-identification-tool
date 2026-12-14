# Topic Identification Tool for MBA Research

One HTML file for scholars: `dist/Topic_Identification_Tool.html` (also copied one level up). Open it in Chrome or Edge. No internet, no install, no other files.

## For the facilitator
- Edit a prompt: change the text file in `src/prompts/` (for example `s1.txt`), then run `python build.py`.
- Change step titles, fields, checks or links between steps: edit `src/steps.json`, then run `python build.py`.
- Change colours or layout: `src/style.css`. Change behaviour: `src/app.js`.
- `python build.py --check` only checks the content (every prompt token has an input, every link between steps exists, no em dashes).
- `python tests/test_ui.py` clicks through the whole tool in a browser (needs `pip install playwright` and Chrome).

## How the carry-forward works
Each step has "Your choice" boxes. Those values fill the matching boxes in later steps and the prompts:
Context -> Step 1 domain -> Step 2 subdomain -> (Step 3 leads) -> Step 4 gap and title -> Step 5 question -> Reality check -> Step 8 score -> Topic Card.
A scholar can edit any carried value. A small badge shows "carried from Step N" or "edited", with a button to go back to the carried value.

## Saving
Work autosaves in the browser. Use "Save or load" to copy the session text (or download it) and paste it back later, for example on another computer.
