# Materials tutorial

The tutorial takes under ten minutes and needs no command line. Every step can be done with the keyboard. The same steps are listed under Help, Reference checks, Atoms in a box.

## Create the starter project

On the Home page, press Set up on the crystal card, “Crystal melting into a liquid”. It creates a simulation with a face-centered cubic lattice of 256 atoms at density 0.8 and opens the designer.

## Check the structure

Open the atoms of the simulation (My simulations, the simulation’s name, Atoms). The cell and the positions of all 256 atoms are listed in units of σ.

## Run the simulation

On the setup page (the simulation’s Set up a run link) keep the values and choose Run live. The atoms move while the engine calculates; you can pause or change the speed.

## Scrub the trajectory

When the run ends, drag the slider under the picture. Each position is one stored frame; nothing is interpolated.

The Trajectory view under Analysis adds measurements. To measure a distance, give two atom ids and choose Euclidean or minimum image. "Unwrap positions" adds the periodic image counts back to the positions.

## Compute the radial distribution function

Under Analysis, open the Results view and choose Compute RDF.

## Export the run

On the run page, choose Export beside the name. The ZIP file holds the input, the results and the instructions to replay the run.
