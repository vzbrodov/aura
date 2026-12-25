# AURA

AURA is a scientific IDE in early development. It shows you what changed
between two runs of your code.

You can run a Python or Julia script in your project folder and compare two
runs in a browser. The report works offline. You do not need an AI account.

The desktop and web apps use [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).
The build is experimental. We have tested the Python example and the report.
We still need to test the full apps and the Julia example.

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

If you have Julia on your PATH, try the same calculation in Julia.

```sh
python3 aura.py run projects/light-curve --input data/flux.csv src/period.jl 5
```

Open the updated report. Check the results and the files that changed.
Two scripts can agree and still use the same wrong assumption.

## Use your own files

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

## Read a run

Each folder in `.aura/runs/` holds a copy of the main script, its output,
error log and a `run.json` file. The record includes the arguments, start
and end times, and Python or Julia version. AURA saves a hash for each
listed input and for common package files. A hash lets you check if a file
changed. You still need to keep the data and any other code you used.

For a table of results, print one JSON object with numbers, such as
`{"period_h": 4, "rmse": 0}`. Keep it under 64 KiB. AURA keeps other text
in `stdout.txt`. Open `.aura/report.html` to compare runs.

Only run scripts you trust. They have your local file and network access.
Keep secrets out of arguments. Check the logs, file names and results before
you share a report. An AI provider may receive project text when you use
an agent.

## Build the apps

You need Git, Node.js and pnpm or Corepack. The first build needs internet
access. The prepare step gets the exact source version in `vendor/harness`
and makes an AURA copy in `build/harness`. It leaves the original files alone.

```sh
python3 scripts/harness.py prepare
python3 scripts/harness.py install
python3 scripts/harness.py web
```

For the desktop app, use `python3 scripts/harness.py desktop` after install.
Both commands use a separate profile in `~/.aura/harness`.

Open your study folder as a workspace. Select **AURA · Runs** and open
`.aura/runs.json`. Load the file again after a new run. New projects include
the [check-result skill](skills/check-result/SKILL.md). You can ask an agent
to check two runs and suggest a test for another explanation.

## Tests

```sh
python3 -m unittest discover -s tests -v
```

The Julia test runs when Julia is on your PATH.

## Credits

AURA is an independent project by [vzbrodov](https://github.com/vzbrodov).
DeepSeek built the original agent software. We use it under the
[MIT license](LICENSE). See [third-party software](THIRD_PARTY_NOTICES.md)
for the source version and other licenses.
