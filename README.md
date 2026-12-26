# AURA

AURA is a scientific IDE in early development. You can edit scripts,
plot data, compare runs and keep a reading list for each project.

You can run a Python or Julia script in your project folder and compare two
runs in a browser. The report works offline. You do not need an AI account.

The desktop and web apps are experimental. We have tested the report and
checked that the Python and Julia examples give the same results.

## Download for Linux

Choose a package for your x86-64 computer. You can also browse
[all releases](https://github.com/vzbrodov/aura/releases). The packages are unsigned.

| System | Download | Install from the download folder |
| --- | --- | --- |
| Ubuntu 24.04 | [Download .deb](https://github.com/vzbrodov/aura/releases/latest/download/aura-linux-amd64.deb) | `sudo apt install ./aura-linux-amd64.deb` |
| Fedora with Python 3.12 or newer | [Download .rpm](https://github.com/vzbrodov/aura/releases/latest/download/aura-linux-x86_64.rpm) | `sudo dnf install ./aura-linux-x86_64.rpm` |

To check a download, save [SHA256SUMS](https://github.com/vzbrodov/aura/releases/latest/download/SHA256SUMS)
in the same folder and run `sha256sum --check --ignore-missing SHA256SUMS`.

Open **AURA** from your apps menu. To try the example, run
`aura-run demo light-curve` in a terminal. You can use `aura-run` in place of
`python3 aura.py` in the steps below. Install Julia separately if you need it.

## Try a light curve

Use Python 3.12 or later. From the root of this repository, run

```sh
python3 aura.py demo projects/light-curve
```

Open the HTML file that the command prints. The example uses a made-up star
whose brightness repeats every four hours. The script tries two periods.
The four-hour model fits the sample exactly. The six-hour model has an error
of 1. The error is the root mean square error (RMSE) in the same units as the
brightness.

You can change the period and run the test again.

```sh
python3 aura.py run projects/light-curve --input data/flux.csv src/period.py 5
```

If you have Julia installed, try the same calculation in Julia.

```sh
python3 aura.py run projects/light-curve --input data/flux.csv src/period.jl 5
```

Open the updated report. Check the results and the files that changed.
Two scripts can agree and still use the same wrong assumption.

## Work in Study

Open the light curve folder in a session in the Linux app or the local
web app. Select **Study** in the sidebar. The project owner can use this
panel on a Linux host with Python 3. You can also choose **Open Study**
above the chat box.

Use **Explorer** on the left to open files. In a Python or Julia script,
click a name in **Outline** to jump to its line. Each tab keeps your place
in the code, the plot settings or the last run output. Choose **Chat** to
return to the conversation and keep your tabs open.

| Shortcut | Action |
| --- | --- |
| Ctrl+P | Find a file by name or path. |
| Ctrl+B | Show or hide Explorer. |
| Ctrl+F | Find text in the editor. Press Enter for the next match or Shift+Enter for the previous one. |
| Ctrl+S | Save your edits. |
| F5 | Review the command for a saved script. |

Use the two panel buttons next to **Chat** to make room for the editor.
Drag a divider or focus it and use the arrow keys. Double-click it to
reset its width. The sun or moon button switches between light and dark
themes. Study follows the chat theme until you choose your own.
On a small screen, you see one panel at a time.

### Try the light curve example

1. Open `data/flux.csv`. Choose `hour` for X and `flux` for Y. Each point
   shows one observation. AURA skips rows with a missing or invalid value
   on either axis and shows the count below the plot.
2. Enter `4` in **Period** to see how the observations line up over one
   cycle. Phase zero starts at the smallest X value in the plot. Try `6`,
   then clear the field to return to the original times. Point at a dot
   or focus the plot and use the left and right arrows to read the
   original values.
3. Select **Use as run input** and open `src/period.py` or `src/period.jl`.
   Save any edits with Ctrl+S or Cmd+S. Enter `5` in **Arguments** below the editor.
4. Select **Run** above the code. Check the command, then choose
   **Run now**. The script runs on the Linux host with your permissions.
   Only run projects you trust. Use **Stop** to interrupt a calculation.
5. Read the output and open **Research runs** to compare results.
   For the full logs, open `stdout.txt` and `stderr.txt` in the run folder.

Keep Study open in the same session until the run finishes. Changing
sessions can stop a run. To run from your terminal instead, select
**Copy command** and paste it in the project folder.

To ask about a script, save it and select the lines you want to check.
Choose a role in **Science agents** and add a question. **Draft in chat**
adds the file path, line numbers and question to your current draft.
Check it in Standard mode and send it when you are ready. You can also
use **Copy request**. Choose **Back to Study** above the chat box to
return to the same file and selection.

In an empty chat with a project open, choose **Compare runs**, **Check a
hypothesis** or **Check sources** to start a draft. Edit the question
before you send it. The last two options refer to `question.md`.

For scripts, notes and tables, use UTF-8 files up to 256 KiB. Edit Python, Julia and
Markdown. CSV and TSV tables are read-only and need a header row. The plot
accepts up to 10,000 rows and 128 columns. For large values such as Julian
dates, the axis label shows the starting value to add to the tick marks.

A dot marks each file with unsaved edits. If you close Study, you can
open the file again in the same session to get your edits back. Closing
a file tab lets you discard its edits. Save before you close the app.
If another program changes a file, AURA stops the save. Copy your edits
before you click **Reload from disk**.

### Inspect a FITS image

Open `data/stars.fits` in the demo. The image shows two simulated stars.
Switch between **Linear** and **Asinh** to see how the faint star looks.
Move over the image to read the pixel value. X and Y start at 1 in the
lower left. Open **FITS header** to check the source and units. Choose
**Use as run input** to record the file hash in your next calculation.

Study reads uncompressed FITS files up to 512 MiB. Select a header and
data unit (HDU) or a plane in a 3D cube. For large images, the preview
samples pixels at the step shown below the image. Brightness uses the
1st and 99th percentiles of the sample when they differ. Use the original
file for measurements. Tables and other unsupported HDUs show headers only.

### Run notebook cells

In **Study**, open `light-curve.ipynb` or select **New notebook**. Enter
a name and choose Python or Julia. Opening a notebook does not run code.

1. In the demo, select **Run all**. Check the code before you confirm.
   Cells run with your permissions on the project host. AURA asks once
   per session. It stops at the first error.
2. Select **+ Code**, type `sum(hours)` and press Shift+Enter. The result
   is `15`. This cell uses the peak hours from the previous cell.
3. Use **+ Markdown** for notes. Select **Save notebook** or press Ctrl+S
   or Cmd+S inside a cell to save the code, notes and results.
   To remove saved results, choose **Clear outputs** and save again.

Use **Actions** on a cell to insert code or Markdown above or below it,
move it up or down, or delete it. Moving a cell keeps its results and
metadata. **Run all** follows the new order. Moving or deleting cells
leaves variables in memory until you restart the interpreter.

### Check notebook outputs

Choose **Check outputs** to run the current code, including unsaved edits,
in order in a fresh Python or Julia interpreter. Review the code before
confirming each check. It can still write files and use the network.
AURA keeps your working interpreter, cell results and draft intact.
**Stop check** ends only the temporary interpreter.

The summary counts matches, changes and cells without a previous result.
Choose **View cell** to see the fresh output below the original. A check
stops at the first error. For example, if a calculation depends on a
variable from a deleted cell, you can see where the fresh run fails.

Study compares displayed text exactly and compares PNG files byte for
byte. Hidden outputs are marked separately. A different timestamp or PNG
metadata can cause a difference even when the numbers agree. Matching
outputs alone cannot verify the data, environment or scientific method.

### Track notebook inputs

In the notebook, choose **Check inputs**. Filter the project files by
name, select up to 16 CSV, TSV or uncompressed FITS files and choose
**Done**. By default each tab keeps its own selection until you close
or reload it. **Clear all** removes the selection for future checks.
You can also open a data file, choose **Use as run input** and toggle
**Track input during checks** in the notebook. Choosing another script
input leaves the files already selected for that notebook in place.

To reuse the selection, enable **Save paths in notebook** and choose
**Save notebook**. AURA stores only project-relative paths in
`metadata.aura.check_inputs`. Anyone with the notebook can see those
paths. While the option is on, saving the notebook also saves changes
to the selection. To remove stored paths and keep the current selection
for this tab, turn the option off and save again.

On reopening, Study restores the paths and checks their directory
entries without reading the data or running code. Open **Check inputs**
to see which paths are unavailable. Restore the file or deselect it
and choose a replacement. Save the notebook to keep the new selection.
Study ignores invalid lists and preserves them during ordinary edits.

**Check outputs** lists the paths for confirmation, then reads each
file on the project host before and after execution. Each file must be
a regular project file up to 512 MiB without links. If an initial read
fails, no cells run. If a final read fails, Study marks that hash as
unavailable and continues with the other files. Stopping the check
leaves any remaining hashes unavailable.

Study reads the files one at a time. Tracking does not pass paths to
your code or establish which files it used. A change reversed between
two reads can go undetected.

### Keep an output check

Before editing or running another cell, select **Export** in the check
summary. **Download HTML** saves a printable report that opens offline.
**Download JSON** saves the same findings for use in a script. Both
include the project-relative notebook path, the language, UTC times,
whether the notebook had unsaved edits and a result for every code cell.
Cell numbers include Markdown and raw cells. After a stop or a lost
connection, **Unconfirmed** means Study requested execution but did not
receive a result. The code may have changed files.

The report omits cell source and plots. Select **Include output excerpts**
to add short samples of changed text and the end of an error message.
This setting is separate from the chat preview. Check the path and any
excerpts before sharing a report.

The JSON schema is `aura.notebook-check.v1`. When the browser supports
Web Crypto, `codeSha256` identifies the code at the start of the check.
It hashes the UTF-8 bytes of `JSON.stringify([language, sources])`, where
`language` is `"Python"` or `"Julia"` and `sources` is an array of code
cell strings in order. It excludes notes, outputs and input files.
The field is `null` if the browser cannot compute the hash.
When tracking is on, both exports include project-relative paths and
SHA-256 hashes of the file bytes. For one file, the JSON object `input`
contains `path`, `beforeSha256` and `afterSha256`. The last value is
`null` when unavailable. For multiple files, `inputs` is an array of
these objects. With tracking off, both fields are omitted.

### Compare two notebook checks

1. After **Check outputs**, choose **Export** and **Download JSON**.
2. Make your changes and check the notebook again. Choose **Compare**
   and open the earlier JSON file for the same notebook path and language.
   Study reads the file locally. Comparing reports runs no code.
3. Read **Saved** and **Current** to see how each fresh run compared with
   the outputs in its own notebook. **Code** compares the cell text,
   including comments and whitespace. **Output** compares the two fresh
   results. A dash means the comparison is unavailable.
4. Choose **Changes only** to hide unchanged files and cells. An edited
   cell stays visible even if it produced the same result. Click a cell
   number to go to its current location. An arrow shows a move from the
   saved position to the current one. **Code cells reordered** means all
   code cells matched and only their execution order changed.

For example, replacing `40 + 2` with `6 * 7` in a cell with a stable ID
shows **Edited** under **Code** and **Same** under **Output**. If the
code is the same but the output differs, check earlier cells, tracked
inputs and the interpreter environment.

Study pairs tracked files by project-relative path, regardless of
selection order. It compares a file across checks only if the before and
after hashes match within each check. **Saved check only** and **Current
check only** identify differences in selection. They do not establish
that the file was added or deleted. Missing hashes and changes during
execution are flagged separately.
You can still compare cells with an older report that has no input data.

Study pairs cells by unique Jupyter IDs. If IDs are missing and the full
code hashes agree, it can pair code cells in order. When the code changes,
Study can still pair a cell missing an ID if its exact code appears once
in each check. Ambiguous matches stay unpaired. For older reports, Study
shows only the comparisons supported by the available hashes. When only
cell numbers are available, check for insertions and moves before
interpreting the statuses. Study skips direct output comparison in this case.

Each JSON cell entry can include these SHA-256 hashes of UTF-8 text.

| Field | Text used for the hash |
| --- | --- |
| `cellKey` | The unique Jupyter cell ID. |
| `sourceSha256` | `JSON.stringify(source)` for the code string at the start of the check, including cells that never ran. |
| `outputSha256` | `JSON.stringify([text, images])` after a successful execution, using the displayed text and ordered base64 PNG strings. |

Hashes can reveal whether a guessed value matches a cell's code or
result. Check reports before sharing them, even when excerpts are off.

### Ask about an output check

After a check finishes or a cell fails, choose **Review check**. Study
opens **Reproducibility** in the agent panel and shows a request preview.
It includes the notebook path, tracked file paths and their status,
a summary and up to eight cell findings, with
failures and changes first. Cell numbers start at 1 and include Markdown
and raw cells.

Use **Include output excerpts** to add short samples of changed text or
an error. This option starts off. Check the preview for private data.
The request does not embed plots or cell source. The agent can read the
saved notebook when you send the request.

Add your question and save any edits before choosing **Draft in chat**.
Review the draft in Standard mode and send it when ready. Changing the
notebook or starting another run clears the check from the agent panel.
Any text you already copied into chat stays in the draft.

### Notebook sessions

Each open notebook has its own interpreter. You can switch tabs and keep
using the same variables. **Restart** clears the variables and keeps the
output on screen. **Stop and reset** ends a running cell and clears the
variables. The interpreter stops when you close or reload the notebook,
close Study, switch sessions or leave it idle for 20 minutes. Run earlier
cells again to restore the variables.

Python uses `.venv/bin/python` in the project if available. Otherwise it
uses the system Python. For Julia, AURA looks on your PATH first, then
checks `~/.juliaup/bin/julia`. Julia runs with `--project=.`.
Both start in the project folder. Study runs ordinary
Python or Julia code. It does not use a Jupyter server, IPython commands
such as `%time`, or interactive widgets.

To plot the demo data, install Matplotlib in the project environment.
After running the first code cell, try this in a new Python cell.

```python
import matplotlib.pyplot as plt

plt.plot([float(row["hour"]) for row in rows],
         [float(row["flux"]) for row in rows], "o-")
plt.xlabel("Hour")
plt.ylabel("Flux")
plt.show()
```

Study displays text and PNG plots. Julia can show a plot when the last
expression returns an object with a PNG display method. HTML stays hidden.
The editor accepts version 4 notebooks up to 4 MiB, with up to 1,000 cells
and 262,144 characters of source and text output. Cell results are saved
in the notebook. Use a script for a separate record in **Research runs**.

## Use your own files

Open a session in an empty folder or one that already has your data.
In **Study**, click the folder name at the top and choose **Set up project**.
AURA creates a hidden
`.aura` folder for runs and papers. It leaves your files in place.
Choose **Create question.md** to write down what you want to test.
If the file exists, you can open it in the editor.

### From a terminal

Start a new project with `python3 aura.py new projects/my-study`.
To keep working in an existing folder, use `attach` once. It only adds a
hidden `.aura` folder. It stops if that folder already exists.

```sh
python3 aura.py attach ../my-study
python3 aura.py run ../my-study --input data/measurements.csv src/fit.py 10
python3 aura.py report ../my-study
```

Use paths from your project folder for the script and data. Repeat
`--input` for each data file. Put script arguments after the script name.

AURA uses the project's `.venv` for Python if it finds one. Otherwise it
uses the Python that started AURA. Julia runs with `--project=.`.
Install the packages your script needs first.

## Choose skills and plugins

In **Study**, click the folder name at the top to open project settings.
A skill gives the agent steps for a task.
Select a name to read the steps, then choose **Add to project**.

| Skill | When to use it |
| --- | --- |
| [check-result](skills/check-result/SKILL.md) | Compare two saved runs and check what changed. |
| [review-period](skills/review-period/SKILL.md) | Check if the times of your observations could explain a peak. |
| [check-sources](skills/check-sources/SKILL.md) | Find which papers support a claim in your notes. |

To add your own steps, choose **Write a skill**. Enter a name such as
`check-units`, describe when to use it and write the instructions.
Choose **Save and enable**. Open the skill and select **Draft in chat**.
Review the request in Standard mode before you send it.

AURA saves these skills in `.dsh/skills` in the project folder. Check
what you share in Git. **Disable skill** keeps the file so you can enable
it later. Start a new session if the skill list is out of date.

Use **Open plugin manager** to install or manage plugins for the app.
Only install plugins you trust. A plugin can run code.

## Find papers

In the Linux app or local web app, open a session in your study folder and
select **Papers**. If this is your first visit, click **Set up library**.
AURA creates a hidden `.aura` folder for your reading list and run history.

1. Select **Find papers** and choose arXiv, NASA ADS or Crossref.
2. Enter a topic such as `stellar rotation` and click **Search**.
3. Check the title and authors. Click **Save** for the citation or
   **Save with PDF** for an arXiv copy when available.

Only the catalog you choose receives the query. NASA ADS needs a token
from your [ADS account](https://ui.adsabs.harvard.edu/user/settings/token).
Set `ADS_API_TOKEN` in the app's environment before you start AURA.

Use **Add manually** to enter a paper offline. In **Saved**, filter by
title, author, year or ID. **Copy key** copies a key for LaTeX.
**Export BibTeX** downloads the full reading list, even with a filter on.
Click **Refresh** to see changes made in another window or the terminal.

The project owner can search and save papers. The app uses
`/usr/bin/python3` on the Linux computer that hosts the workspace.

### Use the terminal

In a project folder, try a topic or an arXiv ID.

```sh
aura-run papers . search "stellar rotation"
aura-run papers . save 1 --pdf
```

The second command saves result 1 from your last search in this project.
Leave out `--pdf` to save just the citation. Check the title and authors
before you cite a result.

For journal articles, try Crossref. For astronomy, you can also use NASA ADS.

```sh
aura-run papers . search "stellar rotation" --source crossref
aura-run papers . search 'title:"stellar rotation"' --source ads
```

Each terminal search replaces the numbered results. The app keeps its
own search results. Saved papers stay in `.aura/papers.json`. If two records
share a DOI, arXiv ID or ADS bibcode, AURA keeps one citation key.

You can also add a paper offline. Replace the example details and file name
with your own. Repeat `--author` for each author.

```sh
aura-run papers . add "Example study" --author "Lee, A." --year 2025 --file study.pdf
aura-run papers .
aura-run papers . bibtex > references.bib
```

The middle command lists the keys. To add a PDF later, use
`aura-run papers . pdf KEY --file study.pdf`. Without `--file`, AURA tries
arXiv if the record has an arXiv ID. PDFs up to 64 MiB go in `papers/`.
Check that folder before you share a project.

From a source checkout, use `python3 aura.py` in place of `aura-run`.

## Read a run

Each folder in `.aura/runs/` holds a copy of the main script, its output,
error log and a `run.json` file. The record includes the arguments, start
and end times, and Python or Julia version. AURA saves a hash for each
listed input and for common package files. A hash lets you check if a file
changed. You still need to keep the data and any other code you used.

For a table of results, print one JSON object with numbers, such as
`{"period_h": 4, "rmse": 0}`. Keep it under 64 KiB. AURA keeps other text
in `stdout.txt`. Open `.aura/report.html` to compare runs.

In the desktop or web app, open a session in your project folder and select
**Research runs**. AURA reads the results from that workspace. Pick a run in
**Run A** to keep it for comparison. After another calculation, click
**Refresh** to see the latest result in **Run B**.

To read a saved file or use version 0.1.0, select **Open runs.json** and
choose `.aura/runs.json` in the project folder. On Linux, press Ctrl+H in
the file picker to show hidden folders.

Only run scripts you trust. They have your local file and network access.
Keep secrets out of arguments. Check the logs, file names and results before
you share a report. An AI provider may receive project text when you use
an agent.

## Repeat a calculation

Use the full run ID from the report in place of `RUN_ID`.

```sh
python3 aura.py verify projects/light-curve RUN_ID
python3 aura.py repeat projects/light-curve RUN_ID
```

The first command checks your current script and tracked files against
the saved run. It also checks the saved script and, for new runs, the output.
It does not run your code.

The second command checks the files again and checks the Python or Julia
version. If they match, AURA runs the same script with the same arguments
and saves a new record. Your script can still change its own output files.
To test a change in the code or data, start a new run with `run`.

AURA only checks the files it recorded. It cannot tell if you changed an
unlisted file or installed a different package outside the project.

## Ask a science agent

Open your project folder in the desktop or web app. Start a session in
**Standard mode** and choose an AI model. Ask for a specialist by name.
You can also choose a single role from the mode menu in a new session.

| Role | Example request |
| --- | --- |
| Literature researcher (`aura-literature`) | Which papers in my library discuss gaps in light curves? Give me their citation keys. |
| Python and Julia programmer (`aura-code`) | Write a Julia test for missing values in the flux column. Show me how to run it. |
| Hypothesis critic (`aura-critic`) | Could the times of our observations explain the four-hour signal? Suggest a test. |
| Reproducibility reviewer (`aura-repro`) | Compare the last two runs. Which files and settings do I need to repeat them? |

To review the light curve example, open **Research runs** and choose two
different runs that finished successfully. Open **Review with two agents**
and click **Copy request**. Paste it into Standard mode in the same project.
You can add your question before you send it. The request asks the critic
and the reproducibility reviewer to check the same two runs independently.

Copying the request only puts text on your clipboard. When you send it,
your AI provider may receive project content that the agents read.
The critic and reviewer can only read and search files. The programmer can
also edit files. The literature researcher can search the web when a search
service is available. None of these four roles has a terminal. Standard
mode has its own tools and permissions.

## Build the apps

Use Git and Node.js 24.22.3 or later in the 24.x series, or Node.js 26.13.1
or later. You also need pnpm 11.28.5 or Corepack. The first build needs
internet access. The prepare step gets the exact source version in `vendor/harness`
and makes an AURA copy in `build/harness`. It leaves the original files alone.

```sh
python3 scripts/harness.py prepare
python3 scripts/harness.py install
python3 scripts/harness.py web
```

For the desktop app, use `python3 scripts/harness.py desktop` after install.
Both commands use a separate profile in `~/.aura/harness`.

## Build Linux packages

Run **Linux packages** in [GitHub Actions](https://github.com/vzbrodov/aura/actions/workflows/linux.yml)
to test a build. Download `aura-linux` from the run page. A manual run uses
version `0.0.0` and keeps the files for seven days.

Pushing a tag such as `v0.1.0` builds both packages and runs the light curve
example from each one. If the checks pass, GitHub publishes both files and
their checksums in Releases. GitHub Packages also gets a copy as an OCI
artifact, for example `ghcr.io/vzbrodov/aura-linux:v0.1.0`.

## Tests

```sh
python3 -m unittest discover -s tests -v
```

The Julia tests check the example and notebook cells. To run them, install
[Juliaup](https://github.com/JuliaLang/juliaup) with Julia 1.12, the version
used in CI. You can run just these checks with
`python3 -m unittest discover -s tests -k test_julia -v`.

## License and credits

See the [MIT license](LICENSE) and [credits](CREDITS.md).
