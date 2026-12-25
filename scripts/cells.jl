# One persistent module per notebook. The host sends one base64 line per cell.
module StudyCells
using Base64

module Workspace
end

function reply(source, count)
    mktemp() do _, out
        mktemp() do _, err
            value, problem = "", ""
            images = String[]
            redirect_stdio(stdin=devnull, stdout=out, stderr=err) do
                try
                    result = Base.include_string(Workspace, source, "cell $count")
                    if result !== nothing && !endswith(rstrip(source), ";")
                        if Base.invokelatest(showable, MIME"image/png"(), result)
                            image = Base.invokelatest(repr, MIME"image/png"(), result)
                            if length(image) <= 1024 * 1024
                                push!(images, base64encode(image))
                            else
                                println(stderr, "Plot too large. Use a smaller figure.")
                            end
                        else
                            value = Base.invokelatest(repr, MIME"text/plain"(), result; context=:limit => true)
                        end
                    end
                catch error
                    problem = sprint(showerror, error)
                end
            end
            fields = [read(seekstart(out), 65536), read(seekstart(err), 65536),
                      first(value, 65536), first(problem, 65536)]
            println(join(vcat(base64encode.(fields), images), "\t"))
            flush(stdout)
        end
    end
end

for (count, line) in enumerate(eachline(stdin))
    reply(String(base64decode(line)), count)
end
end
