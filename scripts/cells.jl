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
            redirect_stdio(stdout=out, stderr=err) do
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
            println(responses, join(vcat(base64encode.(fields), images), "\t"))
            flush(responses)
        end
    end
end

# Keep the host channels separate from cell I/O. Node can pass sockets that
# Julia opens as devnull. Restoring a closed input pipe after EOF also fails.
function channel(n)
    fd = reinterpret(Cint, Base.Libc.dup(Base.RawFD(n)))
    Base.systemerror("dup", fd < 0)
    return Base.fdio(fd, true)
end

const commands = channel(0)
const responses = channel(1)
redirect_stdin(devnull)
for (count, line) in enumerate(eachline(commands))
    reply(String(base64decode(line)), count)
end
end
