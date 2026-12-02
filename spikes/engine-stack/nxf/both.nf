process BOTH {
  container 'ubuntu:22.04'
  conda "${projectDir}/fakeenv"
  input: val x
  output: stdout
  script: "echo hello $x"
}
workflow { Channel.of(1) | BOTH | view }
