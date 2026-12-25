"""Persistent local Python interpreter for one open Study notebook."""

import ast
import base64
import contextlib
import io
import os
import sys
import traceback

LIMIT = 64 * 1024


class Output(io.StringIO):
    def write(self, text):
        available = max(0, LIMIT - self.tell())
        super().write(text[:available])
        if len(text) > available and available:
            super().write("\n[Output shortened]")
        return len(text)


def evaluate(source, namespace, count):
    out, err = Output(), Output()
    value = problem = ""
    images = []
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        try:
            filename = f"<cell {count}>"
            tree = ast.parse(source, filename)
            last = None
            if tree.body and isinstance(tree.body[-1], ast.Expr):
                last = ast.Expression(tree.body.pop().value)
            exec(compile(tree, filename, "exec"), namespace)  # noqa: S102 - user-confirmed notebook code
            if last is not None:
                result = eval(compile(last, filename, "eval"), namespace)
                if result is not None and not source.rstrip().endswith(";"):
                    namespace["_"] = result
                    value = repr(result)
        except BaseException as error:  # noqa: BLE001 - keep the session alive after cell errors
            problem = "".join(traceback.format_exception(error)[-10:])
        pyplot = sys.modules.get("matplotlib.pyplot")
        if pyplot is not None:
            try:
                for number in pyplot.get_fignums():
                    buffer = io.BytesIO()
                    pyplot.figure(number).savefig(buffer, format="png")
                    images.append(buffer.getvalue())
                    if sum(map(len, images)) > 1024 * 1024:
                        images.pop()
                        err.write("\n[Plot limit reached. Use smaller figures.]")
                        break
            except Exception as error:  # noqa: BLE001 - report plotting backend errors
                err.write(f"\nCannot draw plot: {error}")
            finally:
                pyplot.close("all")
    return [
        part[:LIMIT].encode("utf-8", "replace")
        for part in (out.getvalue(), err.getvalue(), value, problem)
    ] + images


def main():
    # Keep the protocol separate from native code writing to stdout or reading stdin.
    reader = os.fdopen(os.dup(0), "rb")
    writer = os.fdopen(os.dup(1), "wb")
    with open(os.devnull, "r+b") as null:
        os.dup2(null.fileno(), 0)
        os.dup2(null.fileno(), 1)
    sys.path.insert(0, os.getcwd())
    namespace = {"__name__": "__main__"}
    for count, line in enumerate(reader, 1):
        source = base64.b64decode(line).decode("utf-8")
        fields = evaluate(source, namespace, count)
        writer.write(b"\t".join(map(base64.b64encode, fields)) + b"\n")
        writer.flush()


if __name__ == "__main__":
    main()
