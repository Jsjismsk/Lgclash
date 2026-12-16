file(SHA256 "${INPUT}" digest)
file(WRITE "${OUTPUT}" "#pragma once\ninline constexpr char lgHelperDigest[] = \"${digest}\";\n")
