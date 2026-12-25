#!/bin/sh
set -eu
cd "$(dirname "$0")"
: "${KOTLIN_HOME:?Point KOTLIN_HOME at the Kotlin compiler distribution}"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
cpk="$KOTLIN_HOME/lib/kotlinx-coroutines-core-jvm.jar"
"$KOTLIN_HOME/bin/kotlinc" clock.kt Test.kt ../../patches/LiveSpeed.kt -cp "$cpk" -d "$out/test.jar"
"$KOTLIN_HOME/bin/kotlin" -cp "$out/test.jar:$cpk" TestKt
