process SAY { 
  input: val x
  output: stdout
  script: "echo hello $x"
}
workflow { Channel.of(1) | SAY | view }
