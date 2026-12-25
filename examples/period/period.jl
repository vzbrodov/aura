# This small example uses a CSV file with two numeric columns.
using Printf

period = parse(Float64, ARGS[1])
isfinite(period) && period > 0 || error("Use a positive period in hours.")
rows = readlines("data/flux.csv")[2:end]
errors = map(rows) do line
    hour, flux = parse.(Float64, split(line, ','))
    flux - (10 + sinpi(2 * hour / period))
end
rmse = sqrt(sum(abs2, errors) / length(errors))
@printf("{\"period_h\": %.17g, \"rmse\": %.8f}\n", period, rmse)
